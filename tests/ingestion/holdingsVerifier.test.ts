import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { computePairwiseStockOverlap } from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import { BUNDLED_BASELINE_HOLDINGS } from '@/lib/ingestion/baselineHoldings';
import { pruneExpiredDebtHoldings, syncHoldings } from '@/lib/ingestion/holdingsSync';
import {
  detectDisclosureDateFromRows,
  excelSerialToIsoDate,
  extractAllSheetsFromWorkbook,
  parseDateFromText,
  shouldAcceptDisclosureUpdate,
  verifyAndParseHoldingsWorkbook,
  verifyAndParseRows,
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
  it('blocks stale or future disclosure dates while allowing corrupted future snapshots to be replaced', () => {
    const currentYear = new Date().getUTCFullYear();
    const futureDate = `${currentYear + 11}-07-24`;

    expect(
      shouldAcceptDisclosureUpdate(
        { disclosureDate: '2026-10-31' },
        HOLDINGS_STALE_DATE_DOC.disclosureDate,
      ),
    ).toBe(false);
    expect(
      shouldAcceptDisclosureUpdate({ disclosureDate: '2026-10-31' }, '2026-10-31'),
    ).toBe(true);
    expect(
      shouldAcceptDisclosureUpdate({ disclosureDate: '2026-10-31' }, '2026-11-30'),
    ).toBe(true);
    expect(shouldAcceptDisclosureUpdate(null, '2026-10-31')).toBe(true);
    expect(shouldAcceptDisclosureUpdate(null, 'invalid-date')).toBe(false);
    expect(shouldAcceptDisclosureUpdate(null, '2026-02-31')).toBe(false);

    // Rejects future incoming disclosure dates (e.g. 2037-07-24)
    expect(shouldAcceptDisclosureUpdate(null, '2037-07-24')).toBe(false);
    expect(shouldAcceptDisclosureUpdate({ disclosureDate: '2026-10-31' }, futureDate)).toBe(false);

    // Replaces corrupted future or pre-2000 snapshot dates (e.g. zerodha-case 2037-07-24)
    expect(shouldAcceptDisclosureUpdate({ disclosureDate: '2037-07-24' }, '2026-10-31')).toBe(true);
    expect(shouldAcceptDisclosureUpdate({ disclosureDate: futureDate }, '2026-10-31')).toBe(true);
    expect(shouldAcceptDisclosureUpdate({ disclosureDate: '1999-12-31' }, '2026-10-31')).toBe(true);
    expect(shouldAcceptDisclosureUpdate({ disclosureDate: '2037-07-24' }, '2037-07-24')).toBe(false);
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
    const emptyTmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'arthadvisor-sync-offline-'));
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network offline'));
    try {
      const summary = await syncHoldings({ dryRun: true, dataDir: emptyTmpDir });
      expect(summary.dryRun).toBe(true);
      expect(summary.amcCount).toBe(56);
      expect(summary.schemeCount).toBe(10);
      expect(summary.statusCounts.baseline).toBe(10);
      expect(summary.statusCounts.manual_upload_needed).toBe(46);
    } finally {
      fetchSpy.mockRestore();
      await fs.rm(emptyTmpDir, { recursive: true, force: true });
    }
  });
});

describe('extractAllSheetsFromWorkbook real AMC formats & Excel serial dates', () => {
  it('handles Excel serial dates, merged Kotak-style Name columns, HDFC Coupon(%) before % to NAV, and footer Grand Total stops', () => {
    const wb = XLSX.utils.book_new();
    // SBI-style serial date 46326 (2026-10-31) + HDFC Coupon(%) column + Kotak offset Name column
    const ws = XLSX.utils.aoa_to_sheet([
      ['SBI Mutual Fund', '007'],
      ['SCHEME NAME :', 'SBI Large Cap Test Fund'],
      ['PORTFOLIO STATEMENT AS ON :', 46326],
      ['Name of the Instrument', '', 'ISIN Code', 'Coupon (%)', 'Industry', '% to NAV'],
      ['', 'HDFC Bank Ltd.', 'INE040A01034', '', 'Banks', 52],
      ['', 'ICICI Bank Ltd.', 'INE090A01021', 7.2, 'Banks', 43],
      ['', 'Clearing Corporation of India Ltd.', '-', '', 'Cash', 5],
      ['', 'GRAND TOTAL (AUM)', '', '', '', 100],
      // Footer line below Grand Total with "TREPS" text must be ignored
      ['', 'Footer Note: TREPS deployment excluded', '', '', '', 12.5],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'SLMF');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const sheets = extractAllSheetsFromWorkbook(buf);
    expect(sheets).toHaveLength(1);
    const parsed = sheets[0].parsed;
    expect(sheets[0].extractedSchemeTitle).toBe('SBI Large Cap Test Fund');
    expect(sheets[0].detectedDisclosureDate).toBe('2026-10-31');
    expect(parsed.verification.passed).toBe(true);
    expect(parsed.verification.totalWeightPct).toBeCloseTo(100, 1);
    expect(parsed.holdings.find((h) => h.isin === 'INE040A01034')?.weightPct).toBeCloseTo(52, 1);
    expect(parsed.holdings.find((h) => h.marketCap === 'Cash / TREPS')?.weightPct).toBeCloseTo(5, 1);
  });

  it('handles TATA-style suffix TOTAL + CASH after PORTFOLIO TOTAL, Quant negative NCA offset, and UTI stacked schemes', () => {
    const wb = XLSX.utils.book_new();
    // Tata-style sheet with suffix TOTAL and 2-digit year
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Tata Test Fund'],
        ['Portfolio as on 31-10-26'],
        ['NAME OF THE INSTRUMENT', 'ISIN CODE', '% to NAV'],
        ['HDFC Bank Ltd.', 'INE040A01034', 95.5],
        ['EQUITY & EQUITY RELATED TOTAL', '', 95.5],
        ['PORTFOLIO TOTAL', '', 95.5],
        ['CASH / NET CURRENT ASSET', '', 4.5],
        ['NET ASSETS', '', 100],
      ]),
      'TATA1',
    );
    // Quant-style sheet with negative NCA-NET CURRENT ASSETS offsetting extra TREPS margin
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['quant Test Flexi Fund as on 30 Oct 2026'],
        ['ISIN', 'NAME OF THE INSTRUMENT', 'INDUSTRY', '% to NAV'],
        ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 99.0],
        ['INCBLO021126', 'TREPS 02-Nov-2026 DEPO 10', 'N.A.', 15.0],
        ['', 'NCA-NET CURRENT ASSETS', 'N.A.', -14.0],
        ['', 'Grand Total', '', 100.0],
      ]),
      'Q1',
    );
    // UTI-style single sheet with multiple stacked SCHEME: sections
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['SCHEME CODE001STARTS'],
        ['SCHEME: UTI - Alpha Index Fund'],
        ['AS OF 31/10/2026'],
        ['NAME OF THE INSTRUMENT', 'ISIN', '% TO NAV'],
        ['ICICI Bank Ltd.', 'INE090A01021', 100],
        ['SCHEME CODE002STARTS'],
        ['SCHEME: UTI - Beta Liquid Fund'],
        ['AS OF 31/10/2026'],
        ['NAME OF THE INSTRUMENT', 'ISIN', '% TO NAV'],
        ['TREPS', '', 100],
      ]),
      'exposure',
    );

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const sheets = extractAllSheetsFromWorkbook(buf);
    expect(sheets).toHaveLength(4);

    const tata = sheets.find((s) => s.sheetName === 'TATA1')!;
    expect(tata.detectedDisclosureDate).toBe('2026-10-31');
    expect(tata.parsed.verification.passed).toBe(true);
    expect(tata.parsed.verification.totalWeightPct).toBeCloseTo(100, 1);

    const quant = sheets.find((s) => s.sheetName === 'Q1')!;
    expect(quant.parsed.verification.passed).toBe(true);

    const utiA = sheets.find((s) => s.extractedSchemeTitle === 'UTI - Alpha Index Fund');
    const utiB = sheets.find((s) => s.extractedSchemeTitle === 'UTI - Beta Liquid Fund');
    expect(utiA?.parsed.verification.passed).toBe(true);
    expect(utiB?.parsed.verification.passed).toBe(true);
  });

  it('skips AMC registration / formerly-known-as preamble headers to extract Union and Zerodha scheme titles', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['', 'ZERODHA CASE MUTUAL FUND (FORMERLY KNOWN AS ZERODHA MUTUAL FUND)'],
        ['', 'MONTHLY PORTFOLIO STATEMENT OF ZERODHA CASE NIFTY 50 INDEX FUND FOR OCTOBER 2026'],
        ['', 'Name of the Instrument', 'ISIN', '% to NAV'],
        ['', 'HDFC Bank Limited', 'INE040A01034', 100],
      ]),
      'ZNFTY',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['', 'UNION MUTUAL FUND'],
        ['', 'Union Mutual Fund - Registration No. MF/066/11/01'],
        ['', 'MONTHLY PORTFOLIO STATEMENT OF UNION ACTIVE MOMENTUM FUND AS ON OCTOBER 31, 2026'],
        ['', 'Name of the Instrument', 'ISIN', '% to NAV'],
        ['', 'Infosys Ltd.', 'INE009A01021', 100],
      ]),
      'Active Momentum',
    );
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const sheets = extractAllSheetsFromWorkbook(buf);
    expect(sheets.find((s) => s.sheetName === 'ZNFTY')?.extractedSchemeTitle).toBe(
      'ZERODHA CASE NIFTY 50 INDEX FUND',
    );
    expect(sheets.find((s) => s.sheetName === 'Active Momentum')?.extractedSchemeTitle).toBe(
      'UNION ACTIVE MOMENTUM FUND',
    );
  });
});

describe('pruneExpiredDebtHoldings 6-month retention guard', () => {
  const baseDoc = BUNDLED_BASELINE_HOLDINGS[0];

  it('prunes expired/delisted debt >180 days when newer data exists, while retaining active or sole snapshots', () => {
    const now = new Date('2026-11-28T00:00:00Z');
    const expiredDebt = {
      ...baseDoc,
      schemeCode: 555001,
      schemeName: 'Test FMP Series 12 (Maturity Mar 2026)',
      category: 'Debt Scheme - Liquid Fund',
      disclosureDate: '2026-01-31', // > 180 days old & matured
    };
    const activeOldDebt = {
      ...baseDoc,
      schemeCode: 555002,
      schemeName: 'Test Active Liquid Fund',
      category: 'Debt Scheme - Liquid Fund',
      disclosureDate: '2026-01-31', // old snapshot, still active in AMFI
    };
    const freshDebt = {
      ...baseDoc,
      schemeCode: 555003,
      schemeName: 'Test Overnight Fund',
      category: 'Debt Scheme - Overnight Fund',
      disclosureDate: '2026-10-31',
    };

    const pruned = pruneExpiredDebtHoldings(
      [expiredDebt, activeOldDebt, freshDebt],
      [{ schemeCode: 555002 }, { schemeCode: 555003 }],
      { now, hasLiveAmfi: true, amcHasNewerData: true },
    );
    expect(pruned.map((d) => d.schemeCode)).toEqual([555002, 555003]);

    // When NO newer data exists anywhere, retain even the expired snapshot
    const retainedWithoutNewer = pruneExpiredDebtHoldings([expiredDebt], [], {
      now,
      hasLiveAmfi: true,
      amcHasNewerData: false,
    });
    expect(retainedWithoutNewer.map((d) => d.schemeCode)).toEqual([555001]);
  });
});

describe('parseDateFromText & excelSerialToIsoDate future-date clamping', () => {
  it('accepts valid past/current-year dates and rejects future, pre-2000, and invalid calendar dates', () => {
    const currentYear = new Date().getUTCFullYear();
    const nextYear = currentYear + 1;
    const shortNext = String(nextYear).slice(-2);

    // Valid dates across all 4 regex branches + Excel serial
    expect(parseDateFromText('2026-10-31')).toBe('2026-10-31');
    expect(parseDateFromText('Portfolio as on 31-Oct-2026')).toBe('2026-10-31');
    expect(parseDateFromText('Statement as of October 31, 2026')).toBe('2026-10-31');
    expect(parseDateFromText('Portfolio_Aug24_2026.xlsx')).toBe('2026-08-24');
    expect(parseDateFromText('Portfolio_Oct15_2026.xlsx')).toBe('2026-10-15');
    expect(parseDateFromText('Portfolio_Aug31_2026.xlsx')).toBe('2026-08-31');
    expect(parseDateFromText('Portfolio_Oct_2026.xlsx')).toBeNull();
    expect(parseDateFromText('Oct2026')).toBeNull();
    expect(parseDateFromText('Aug31')).toBeNull();
    expect(parseDateFromText('31/10/2026')).toBe('2026-10-31');
    expect(parseDateFromText(`31-Dec-${currentYear}`)).toBe(`${currentYear}-12-31`);
    expect(excelSerialToIsoDate(46326)).toBe('2026-10-31');

    // Future dates rejected across all 4 formats + Excel serial
    expect(parseDateFromText('7.18% GOI - 24-Jul-2037')).toBeNull();
    expect(parseDateFromText('2037-07-24')).toBeNull();
    expect(parseDateFromText(`${nextYear}-01-01`)).toBeNull();
    expect(parseDateFromText(`January 01, ${nextYear}`)).toBeNull();
    expect(parseDateFromText('24/07/2037')).toBeNull();
    expect(parseDateFromText(`01/01/${shortNext}`)).toBeNull();
    expect(parseDateFromText('01/01/37')).toBeNull();
    expect(excelSerialToIsoDate(50245)).toBeNull();

    // Invalid calendar dates and pre-2000 dates rejected
    expect(parseDateFromText('31-02-2026')).toBeNull();
    expect(parseDateFromText('31-Nov-2026')).toBeNull();
    expect(parseDateFromText('1999-12-31')).toBeNull();
    expect(excelSerialToIsoDate(36525)).toBeNull();

    // Skips future maturity date and returns subsequent valid disclosure date in same text
    expect(parseDateFromText('6.94% GOI 11-May-2036 Statement as on 31-Oct-2026')).toBe(
      '2026-10-31',
    );
    expect(parseDateFromText(`2037-07-24 Portfolio 2026-10-31`)).toBe('2026-10-31');
  });

  it('prevents zerodha-case 4-row Liquid ETF GOI maturity date (24-Jul-2037) from overriding sheet/filename fallback date', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['ISIN', 'Name of the Instrument', 'Industry / Rating', '% to Net Assets'],
      ['IN0020260025', '6.94% GOI 11-May-2036', 'SOVEREIGN', 0.58888],
      ['IN0020250091', '6.48% GOI 06-Oct-2035', 'SOVEREIGN', 0.2206],
      ['IN0020230077', '7.18% GOI - 24-Jul-2037', 'SOVEREIGN', 0.165634],
      ['', 'Clearing Corporation of India Limited (TREPS)', '-', 0.006479],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Zerodha Liquid ETF');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const fromFilename = extractAllSheetsFromWorkbook(buf, {
      filename: 'Zerodha_Liquid_ETF_31-Oct-2026.xlsx',
    });
    expect(fromFilename).toHaveLength(1);
    expect(fromFilename[0].detectedDisclosureDate).toBe('2026-10-31');
    expect(fromFilename[0].parsed.detectedDisclosureDate).toBe('2026-10-31');

    const fromFallback = extractAllSheetsFromWorkbook(buf, {
      fallbackDate: '2026-10-31',
    });
    expect(fromFallback).toHaveLength(1);
    expect(fromFallback[0].detectedDisclosureDate).toBe('2026-10-31');

    const fromMonthYearFilename = extractAllSheetsFromWorkbook(buf, {
      filename: 'Zerodha_Liquid_ETF_Oct_2026.xlsx',
    });
    expect(fromMonthYearFilename).toHaveLength(1);
    expect(fromMonthYearFilename[0].detectedDisclosureDate).toBe('2026-10-31');

    const fromCompactFilename = extractAllSheetsFromWorkbook(buf, {
      filename: 'Zerodha_Liquid_ETF_31102026.xlsx',
    });
    expect(fromCompactFilename).toHaveLength(1);
    expect(fromCompactFilename[0].detectedDisclosureDate).toBe('2026-10-31');
  });

  it('stops row-scan at headerRowIdx, skips ISIN holding rows, and ignores future fallbackDate', () => {
    const rows: unknown[][] = [
      ['Test Mutual Fund'],
      ['ISIN', 'Instrument Name', 'Sector / Rating', '% to NAV'],
      ['INE528G08352', '9.50% Yes Bank Ltd (23-Dec-2021)', 'CARE D', 45],
      ['IN0020230077', '7.18% GOI - 24-Jul-2037', 'SOVEREIGN', 55],
    ];

    const parsed = verifyAndParseRows(rows, '2026-10-31');
    expect(parsed.verification.passed).toBe(true);
    expect(parsed.detectedHeaderRow).toBe(1);
    expect(parsed.detectedDisclosureDate).toBe('2026-10-31');

    // Rejects future fallbackDate (2037-07-24) instead of propagating it
    const parsedWithFutureFallback = verifyAndParseRows(rows, '2037-07-24');
    expect(parsedWithFutureFallback.detectedDisclosureDate).toBeNull();

    // Direct call with ISIN guard skips ISIN rows even without maxRowExclusive
    expect(detectDisclosureDateFromRows(rows)).toBeNull();
    expect(detectDisclosureDateFromRows(rows, { maxRowExclusive: 1 })).toBeNull();
  });

  it('skips INCEPTION/ALLOTMENT/NFO preamble dates and prioritizes explicit statement date rows (capitalmind regression)', () => {
    const rows: unknown[][] = [
      ['Capitalmind Mutual Fund', ''],
      ['SCHEME NAME :', 'Capitalmind Flexi Cap Fund (An open-ended dynamic equity scheme)'],
      ['INCEPTION DATE :', 'August 04, 2025'],
      ['MONTHLY PORTFOLIO STATEMENT AS ON :', 'October 31, 2026'],
      [],
      ['Name of Instrument / Issuer', 'ISIN', 'Industry / Sector', '% to NAV'],
      ['HDFC Bank Ltd.', 'INE040A01034', 'Banks', 50],
      ['ICICI Bank Ltd.', 'INE090A01021', 'Banks', 50],
    ];

    expect(detectDisclosureDateFromRows(rows, { maxRowExclusive: 5 })).toBe('2026-10-31');
    const parsed = verifyAndParseRows(rows, '2026-10-31');
    expect(parsed.verification.passed).toBe(true);
    expect(parsed.detectedDisclosureDate).toBe('2026-10-31');

    // Also prioritizes explicit statement date row even if an unlabeled date row appears earlier
    const unlabeledEarlierRows: unknown[][] = [
      ['Report generated on 01-Nov-2026'],
      ['Allotment Date : 15-Jun-2024'],
      ['Portfolio Statement As On : 31-Oct-2026'],
    ];
    expect(detectDisclosureDateFromRows(unlabeledEarlierRows)).toBe('2026-10-31');
  });

  it('captures leaf Margin amount and Net Receivable / Payable rows when followed by section Total (AlphaGrep regression)', () => {
    const rows: unknown[][] = [
      ['AlphaGrep Mutual Fund'],
      ['Monthly Portfolio Statement as on 31-Oct-2026'],
      ['ISIN', 'Name of the Instrument', 'Industry / Sector', '% to Net Assets'],
      ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 0.9],
      ['', 'TREPS / Reverse Repo Investments', '', ''],
      ['', 'TREPS', 'Cash', 0.0647],
      ['', 'Total', '', 0.0647],
      ['', 'Margin amount for Derivative positions', '', 0.02386],
      ['', 'Net Receivable / Payable', '', 0.01144],
      ['', 'Total', '', 0.0353],
      ['', 'GRAND TOTAL (AUM)', '', 1],
    ];
    const parsed = verifyAndParseRows(rows, '2026-10-31');
    expect(parsed.verification.passed).toBe(true);
    expect(parsed.verification.totalWeightPct).toBeCloseTo(100, 1);
    expect(parsed.verification.totalEquityPct).toBeCloseTo(90, 1);
    const cashBucket = parsed.holdings.find((h) => h.isin === 'TREPS0000001');
    expect(cashBucket?.marketCap).toBe('Cash / TREPS');
    expect(cashBucket?.weightPct).toBeCloseTo(10, 1);

    // Preserve subtotal exclusion when Net Receivables / Payables is NOT followed by another section Total
    const rowsAsSubtotal: unknown[][] = [
      ['ISIN', 'Name of the Instrument', 'Industry / Sector', '% to Net Assets'],
      ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 95],
      ['', 'Cash / Bank Balance', 'Cash', 5],
      ['', 'Net Receivables / Payables', '', 5],
      ['', 'GRAND TOTAL (AUM)', '', 100],
    ];
    const parsedSubtotal = verifyAndParseRows(rowsAsSubtotal, '2026-10-31');
    expect(parsedSubtotal.verification.passed).toBe(true);
    expect(parsedSubtotal.verification.totalWeightPct).toBeCloseTo(100, 1);
  });

  it('splits multiline HSBC header cells to extract exact scheme names instead of AMC banner or "Mutual Fund Units"', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [
        'HSBC Mutual Fund\r\nHSBC Multi Asset Active FOF\r\nHSBC Multi Asset Active FOF(An open-ended multi asset Fund of Fund scheme)\r\nPortfolio Statement as of October 31, 2026',
      ],
      ['Name of the Instrument', 'ISIN', 'Rating/Industries', 'Percentage to Net Assets'],
      ['Mutual Fund Units'],
      ['SBI Gold Fund', 'INF200K01HA8', 'Mutual Fund Units', 0.98],
      ['TREPS', '', 'Cash', 0.02],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'HOMSMS');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const sheets = extractAllSheetsFromWorkbook(buf, { filename: 'hsbc-multi-asset-active-fof-31-oct-2026' });
    expect(sheets).toHaveLength(1);
    expect(sheets[0].extractedSchemeTitle).toBe('HSBC Multi Asset Active FOF');
    expect(sheets[0].parsed.verification.passed).toBe(true);
    expect(sheets[0].detectedDisclosureDate).toBe('2026-10-31');
  });
});
