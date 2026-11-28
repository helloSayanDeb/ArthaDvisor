import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { computePairwiseStockOverlap } from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import { BUNDLED_BASELINE_HOLDINGS } from '@/lib/ingestion/baselineHoldings';
import { syncHoldings } from '@/lib/ingestion/holdingsSync';
import {
  shouldAcceptDisclosureUpdate,
  verifyAndParseHoldingsWorkbook,
} from '@/lib/ingestion/holdingsVerifier';
import {
  buildDecimalScaledHoldingsXlsxBuffer,
  buildOverweightHoldingsXlsxBuffer,
  buildUnderweightHoldingsXlsxBuffer,
  buildValidHoldingsXlsxBuffer,
  HOLDINGS_CLOUDFLARE_HTML_BUFFER,
  HOLDINGS_PDF_BUFFER,
  HOLDINGS_STALE_DATE_DOC,
} from '../e2e/fixtures/holdings';

describe('verifyAndParseHoldingsWorkbook', () => {
  it('verifies valid percentage-scaled XLSX workbook and preserves weights near 100%', () => {
    const res = verifyAndParseHoldingsWorkbook(buildValidHoldingsXlsxBuffer());
    expect(res.verification.passed).toBe(true);
    expect(res.scaledFromDecimal).toBe(false);
    expect(res.holdings.length).toBe(12);
    expect(res.verification.totalWeightPct).toBeCloseTo(100, 1);
    expect(res.verification.validIsinRatio).toBe(1);
  });

  it('auto-normalizes decimal-scaled XLSX weights (e.g. 0.105 -> 10.5%)', () => {
    const res = verifyAndParseHoldingsWorkbook(buildDecimalScaledHoldingsXlsxBuffer());
    expect(res.verification.passed).toBe(true);
    expect(res.scaledFromDecimal).toBe(true);
    expect(res.verification.totalWeightPct).toBeCloseTo(100, 1);
    expect(res.holdings[0].weightPct).toBeCloseTo(10.5, 1);
  });

  it('rejects underweight (<97%) and overweight (>103%) workbooks', () => {
    const under = verifyAndParseHoldingsWorkbook(buildUnderweightHoldingsXlsxBuffer());
    expect(under.verification.passed).toBe(false);
    expect(under.verification.totalWeightPct).toBeLessThan(97);

    const over = verifyAndParseHoldingsWorkbook(buildOverweightHoldingsXlsxBuffer());
    expect(over.verification.passed).toBe(false);
    expect(over.verification.totalWeightPct).toBeGreaterThan(103);
  });

  it('rejects non-spreadsheet PDF and Cloudflare HTML challenge payloads cleanly', () => {
    const pdfRes = verifyAndParseHoldingsWorkbook(HOLDINGS_PDF_BUFFER);
    expect(pdfRes.verification.passed).toBe(false);
    expect(pdfRes.verification.warnings[0]).toMatch(/PDF/i);

    const cfRes = verifyAndParseHoldingsWorkbook(HOLDINGS_CLOUDFLARE_HTML_BUFFER);
    expect(cfRes.verification.passed).toBe(false);
    expect(cfRes.verification.warnings[0]).toMatch(/HTML|anti-bot/i);
  });

  it('locates headers past preamble rows, merges duplicate ISINs, and separates TREPS/Cash', () => {
    const aoa: unknown[][] = [
      ['PPFAS Mutual Fund'],
      ['Monthly Portfolio Statement as on 31-Oct-2026'],
      [],
      ['ISIN', 'Name of the Instrument', 'Industry / Sector', '% to Net Assets'],
      ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 40],
      ['INE040A01034', 'HDFC Bank Ltd. (Tranche B)', 'Banks', 10],
      ['INE009A01021', 'Infosys Ltd.', 'IT - Software', 35],
      ['', 'TREPS / Reverse Repo', 'Cash & Cash Equivalents', 15],
      ['', 'Grand Total', '', 100],
    ];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, 'Monthly');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const res = verifyAndParseHoldingsWorkbook(buf);
    expect(res.detectedHeaderRow).toBe(3);
    expect(res.detectedDisclosureDate).toBe('2026-10-31');
    expect(res.verification.passed).toBe(true);
    expect(res.holdings.find((h) => h.isin === 'INE040A01034')?.weightPct).toBeCloseTo(50, 2);
    expect(res.holdings.find((h) => h.marketCap === 'Cash / TREPS')?.weightPct).toBeCloseTo(15, 2);
    expect(res.verification.totalEquityPct).toBeCloseTo(85, 2);
  });
});

describe('shouldAcceptDisclosureUpdate', () => {
  it('blocks stale disclosure dates from overwriting newer snapshots', () => {
    expect(
      shouldAcceptDisclosureUpdate(
        { disclosureDate: '2026-10-31' },
        HOLDINGS_STALE_DATE_DOC.disclosureDate,
      ),
    ).toBe(false);
    expect(
      shouldAcceptDisclosureUpdate({ disclosureDate: '2026-10-31' }, '2026-11-30'),
    ).toBe(true);
    expect(shouldAcceptDisclosureUpdate(null, '2026-10-31')).toBe(true);
    expect(shouldAcceptDisclosureUpdate(null, 'invalid-date')).toBe(false);
  });
});

describe('BUNDLED_BASELINE_HOLDINGS realism & invariants', () => {
  it('enforces ~100% total weight, unique valid ISINs, realistic single-stock equity caps, and overlap invariants', () => {
    expect(BUNDLED_BASELINE_HOLDINGS).toHaveLength(10);

    for (const doc of BUNDLED_BASELINE_HOLDINGS) {
      expect(doc.verification.passed).toBe(true);
      expect(doc.verification.totalWeightPct).toBeCloseTo(100, 1);

      const seenIsins = new Set<string>();
      const isIndexFund = doc.category.toLowerCase().includes('index');

      for (const h of doc.holdings) {
        expect(seenIsins.has(h.isin), `Duplicate ISIN ${h.isin} in ${doc.schemeCode}`).toBe(false);
        seenIsins.add(h.isin);

        if (h.marketCap !== 'Cash / TREPS' && h.marketCap !== 'Debt / Sovereign') {
          const cap = isIndexFund ? 12.0 : 10.0;
          expect(
            h.weightPct,
            `${doc.schemeName} -> ${h.instrumentName} (${h.weightPct}%) exceeds ${cap}% cap`,
          ).toBeLessThanOrEqual(cap);
        }
      }
    }

    const ppfas = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 122639)!;
    const hdfc = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 118989)!;
    const uti = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 120716)!;
    const pairs = computePairwiseStockOverlap([ppfas, hdfc, uti]);

    expect(pairs[0]?.overlapPct).toBeCloseTo(47.5, 1);
    expect(
      pairs.find((p) => p.schemeCodeA === 122639 && p.schemeCodeB === 118989)?.overlapPct,
    ).toBeCloseTo(38.9, 1);

    // Verify corrected NSE ISINs for Kirloskar Brothers, Fortis Healthcare, and Supreme Industries
    const nippon = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 118778)!;
    const kotak = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 120164)!;
    const dsp = BUNDLED_BASELINE_HOLDINGS.find((d) => d.schemeCode === 119242)!;
    expect(nippon.holdings.find((h) => h.instrumentName.includes('Kirloskar Brothers'))?.isin).toBe(
      'INE732A01036',
    );
    expect(kotak.holdings.find((h) => h.instrumentName.includes('Fortis Healthcare'))?.isin).toBe(
      'INE061F01013',
    );
    expect(kotak.holdings.find((h) => h.instrumentName.includes('Supreme Industries'))?.isin).toBe(
      'INE195A01028',
    );
    expect(dsp.holdings.find((h) => h.instrumentName.includes('Supreme Industries'))?.isin).toBe(
      'INE195A01028',
    );
  });

  it('syncHoldings falls back cleanly to 56 AMCs when offline in dryRun mode', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));
    try {
      const summary = await syncHoldings({ dryRun: true });
      expect(summary.dryRun).toBe(true);
      expect(summary.amcCount).toBe(56);
      expect(summary.schemeCount).toBe(10);
      expect(summary.statusCounts.baseline).toBe(10);
      expect(summary.statusCounts.manual_upload_needed).toBe(46);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
