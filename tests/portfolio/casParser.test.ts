import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { parseCasTextLines } from '@/features/portfolio-xray/helpers/casParser';
import {
  parsePortfolioCsv,
  parsePortfolioJson,
} from '@/features/portfolio-xray/helpers/portfolioImportExport';
import { CAMS_DETAILED_CAS, KFINTECH_SUMMARY_CAS } from '../e2e/fixtures/cas';
import {
  INVALID_PORTFOLIO_CSV,
  INVALID_PORTFOLIO_JSON,
  VALID_PORTFOLIO_CSV,
  VALID_PORTFOLIO_JSON,
} from '../e2e/fixtures/portfolios';

pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
  path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
).href;

const STANDARD_FONT_DATA_URL = `${pathToFileURL(
  path.resolve('node_modules/pdfjs-dist/standard_fonts'),
).href}/`;

async function extractGroupedLines(bytes: Uint8Array, password: string): Promise<string[]> {
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  }).promise;

  try {
    const lines: string[] = [];
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const byY = new Map<number, Array<{ x: number; text: string }>>();
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const t = item.transform as number[];
        const y = Math.round(t[5] / 2) * 2;
        if (!byY.has(y)) byY.set(y, []);
        byY.get(y)!.push({ x: t[4], text: item.str.trim() });
      }
      for (const y of Array.from(byY.keys()).sort((a, b) => b - a)) {
        lines.push(
          byY
            .get(y)!
            .sort((a, b) => a.x - b.x)
            .map((i) => i.text)
            .join(' '),
        );
      }
    }
    return lines;
  } finally {
    await doc.destroy();
  }
}

describe('parseCasTextLines (CAMS Detailed & KFintech Summary)', () => {
  it('parses decrypted CAMS Detailed CAS PDF lines with transactions, XIRR, and skips closed 0-unit folios', async () => {
    const lines = await extractGroupedLines(CAMS_DETAILED_CAS.bytes, CAMS_DETAILED_CAS.password);
    const parsed = parseCasTextLines(lines);

    expect(parsed.sourceFormat).toBe('CAMS_KFINTECH_DETAILED');
    expect(parsed.investorName).toBe('Aarav Mehta');
    expect(parsed.holdings).toHaveLength(3);
    expect(parsed.holdings.map((h) => h.isin)).toEqual(CAMS_DETAILED_CAS.expectedIsins);

    const ppfas = parsed.holdings[0];
    expect(ppfas.schemeCode).toBe(122639);
    expect(ppfas.folioNumber).toBe('12345678 / 90');
    expect(ppfas.transactions).toHaveLength(4);
    expect(ppfas.marketValue).toBeCloseTo(87569.86, 2);
    expect(ppfas.xirrPct).not.toBeNull();

    const nippon = parsed.holdings[2];
    expect(nippon.planType).toBe('Regular');
    expect(parsed.warnings.some((w) => w.includes('zero-balance'))).toBe(true);
  });

  it('parses real-world CAMS CAS lines with PAN/KYC suffix, alphanumeric RTA codes, Total Cost Value, and FIFO cost basis', () => {
    const realCams = parseCasTextLines([
      'Consolidated Account Statement',
      'Statement Period: 01-Apr-2024 To 31-Oct-2026',
      'Investor Name: Rohan Sharma',
      'PPFAS Mutual Fund',
      'Folio No: 12345678 / 90 PAN: ABCDE1234F KYC: OK',
      'P123 - Parag Parikh Flexi Cap Fund - Direct Plan - Growth (ISIN: INF879O01027)',
      '05-Jan-2025 SIP Purchase 50,000.00 625.000 80.0000 625.000',
      '15-Apr-2025 Redemption -60,000.00 -600.000 100.0000 25.000',
      'Closing Unit Balance: 25.000 Total Cost Value: INR 2,000.00 Market Value on 31-Oct-2026: INR 2,225.00 NAV on 31-Oct-2026: INR 89.0000',
    ]);
    expect(realCams.holdings).toHaveLength(1);
    expect(realCams.holdings[0].folioNumber).toBe('12345678 / 90');
    expect(realCams.holdings[0].schemeName).toBe('Parag Parikh Flexi Cap Fund - Direct Plan - Growth');
    expect(realCams.holdings[0].costValue).toBeCloseTo(2000, 2);
    expect(realCams.holdings[0].marketValue).toBeCloseTo(2225, 2);

    const fifoFallback = parseCasTextLines([
      'PPFAS Mutual Fund',
      'Folio No: 99988877/01',
      '122639 - Parag Parikh Flexi Cap Fund - Direct Plan - Growth - ISIN: INF879O01027',
      '05-Jan-2025 Purchase 100,000.00 1000.000 100.0000 1000.000',
      '15-Apr-2025 Redemption -110,000.00 -550.000 200.0000 450.000',
      'Closing Unit Balance: 450.000 Valuation on 31-Oct-2026: INR 90,000.00 NAV: 200.0000',
    ]);
    expect(fifoFallback.holdings).toHaveLength(1);
    expect(fifoFallback.holdings[0].costValue).toBeCloseTo(45000, 2);
  });

  it('parses decrypted KFintech Summary CAS PDF lines accurately', async () => {
    const lines = await extractGroupedLines(
      KFINTECH_SUMMARY_CAS.bytes,
      KFINTECH_SUMMARY_CAS.password,
    );
    const parsed = parseCasTextLines(lines);

    expect(parsed.sourceFormat).toBe('CAMS_KFINTECH_SUMMARY');
    expect(parsed.investorName).toBe('Priya Nair');
    expect(parsed.holdings).toHaveLength(2);
    expect(parsed.holdings.map((h) => h.isin)).toEqual(KFINTECH_SUMMARY_CAS.expectedIsins);
    expect(parsed.holdings[0].costValue).toBeCloseTo(92500, 2);
    expect(parsed.holdings[0].marketValue).toBeCloseTo(111294.5, 2);
  });
});

describe('parsePortfolioCsv and parsePortfolioJson', () => {
  it('parses valid RFC-4180 CSV and JSON exports and rejects malformed inputs', () => {
    const csvRes = parsePortfolioCsv(VALID_PORTFOLIO_CSV);
    expect(csvRes.holdings).toHaveLength(3);
    expect(csvRes.holdings[0].schemeCode).toBe(122639);
    expect(() => parsePortfolioCsv(INVALID_PORTFOLIO_CSV)).toThrow();

    const jsonRes = parsePortfolioJson(VALID_PORTFOLIO_JSON);
    expect(jsonRes.holdings).toHaveLength(3);
    expect(jsonRes.investorName).toBe('Aarav Mehta');
    expect(() => parsePortfolioJson(INVALID_PORTFOLIO_JSON)).toThrow();
  });
});
