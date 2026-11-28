import { zipSync } from 'fflate';
import * as XLSX from 'xlsx';
import type {
  AmcSyncStatus,
  FundHoldingsDocument,
  HoldingsManifest,
  MarketCapTier,
  StockHolding,
} from '~types/holdings';
import { AMFI_56_AMCS, amcNameToId } from './amfi';

interface XlsxHoldingRow {
  ISIN: string;
  'Instrument Name': string;
  Sector: string;
  'Market Cap': MarketCapTier;
  'Weight (%)': number;
  Quantity: number;
  'Market Value (Lakhs)': number;
}

const VALID_STOCK_BASE: ReadonlyArray<{
  isin: string;
  name: string;
  sector: string;
  cap: MarketCapTier;
  weight: number;
}> = [
  { isin: 'INE040A01034', name: 'HDFC Bank Ltd.', sector: 'Financial Services', cap: 'Large Cap', weight: 10.5 },
  { isin: 'INE090A01021', name: 'ICICI Bank Ltd.', sector: 'Financial Services', cap: 'Large Cap', weight: 9.25 },
  { isin: 'INE009A01021', name: 'Infosys Ltd.', sector: 'Information Technology', cap: 'Large Cap', weight: 8.75 },
  { isin: 'INE002A01018', name: 'Reliance Industries Ltd.', sector: 'Oil Gas & Consumable Fuels', cap: 'Large Cap', weight: 8.5 },
  { isin: 'INE154A01025', name: 'ITC Ltd.', sector: 'Fast Moving Consumer Goods', cap: 'Large Cap', weight: 8.0 },
  { isin: 'INE467B01029', name: 'Tata Consultancy Services Ltd.', sector: 'Information Technology', cap: 'Large Cap', weight: 8.0 },
  { isin: 'INE397D01024', name: 'Bharti Airtel Ltd.', sector: 'Telecommunication', cap: 'Large Cap', weight: 7.5 },
  { isin: 'INE238A01034', name: 'Axis Bank Ltd.', sector: 'Financial Services', cap: 'Large Cap', weight: 7.5 },
  { isin: 'INE075A01022', name: 'Wipro Ltd.', sector: 'Information Technology', cap: 'Large Cap', weight: 7.0 },
  { isin: 'INE860A01027', name: 'HCL Technologies Ltd.', sector: 'Information Technology', cap: 'Large Cap', weight: 7.0 },
  { isin: 'INE018A01030', name: 'Larsen & Toubro Ltd.', sector: 'Construction', cap: 'Large Cap', weight: 9.0 },
  { isin: 'INE296A01024', name: 'Bajaj Finance Ltd.', sector: 'Financial Services', cap: 'Large Cap', weight: 9.0 },
];

function buildHoldingsXlsxBuffer(
  sheetTitle: string,
  rows: XlsxHoldingRow[]
): Buffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, sheetTitle);
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out);
}

function toXlsxRows(
  scaleFactor: number,
  overrideWeights?: number[]
): XlsxHoldingRow[] {
  return VALID_STOCK_BASE.map((item, idx) => {
    const rawWeight = overrideWeights?.[idx] ?? item.weight;
    return {
      ISIN: item.isin,
      'Instrument Name': item.name,
      Sector: item.sector,
      'Market Cap': item.cap,
      'Weight (%)': Number((rawWeight * scaleFactor).toFixed(4)),
      Quantity: 100_000 + idx * 15_000,
      'Market Value (Lakhs)': Number((rawWeight * 450).toFixed(2)),
    };
  });
}

export function buildValidHoldingsXlsxBuffer(): Buffer {
  return buildHoldingsXlsxBuffer('Portfolio', toXlsxRows(1));
}

export function buildDecimalScaledHoldingsXlsxBuffer(): Buffer {
  return buildHoldingsXlsxBuffer('Portfolio', toXlsxRows(0.01));
}

export function buildUnderweightHoldingsXlsxBuffer(): Buffer {
  // Sums to 91.50% (< 97%)
  return buildHoldingsXlsxBuffer('Portfolio', toXlsxRows(0.915));
}

export function buildOverweightHoldingsXlsxBuffer(): Buffer {
  // Sums to 108.50% (> 103%)
  return buildHoldingsXlsxBuffer('Portfolio', toXlsxRows(1.085));
}

export const HOLDINGS_PDF_BUFFER: Buffer = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj',
    '4 0 obj << /Length 120 >> stream',
    'BT /F1 10 Tf 40 740 Td (INE040A01034 HDFC Bank Ltd. Financial Services 10.50%) Tj T* (INE090A01021 ICICI Bank Ltd. Financial Services 9.25%) Tj ET',
    'endstream endobj',
    'xref',
    '0 5',
    '0000000000 65535 f ',
    'trailer << /Size 5 /Root 1 0 R >>',
    'startxref',
    '0',
    '%%EOF',
  ].join('\n'),
  'utf8'
);

export const HOLDINGS_CLOUDFLARE_HTML_BUFFER: Buffer = Buffer.from(
  '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body><h1>Attention Required! | Cloudflare</h1><p>Please enable cookies and JavaScript to view AMC disclosure downloads.</p></body></html>',
  'utf8'
);

export function buildDebtHoldingsXlsxBuffer(): Buffer {
  const wb = XLSX.utils.book_new();
  const rows: Array<Array<string | number>> = [
    ['PORTFOLIO STATEMENT AS ON :', '31-Oct-2026'],
    ['SCHEME NAME :', 'Artha Debt & Money Market Disclosure Fund - Direct Plan - Growth'],
    ['ISIN', 'Instrument Name', 'Industry / Sector', 'Market Cap', 'Weight (%)', 'Quantity', 'Market Value (Lakhs)'],
    ['IN0020230077', '7.18% GOI - 24-Jul-2037', 'Sovereign', 'Debt / Sovereign', 22.5, 250_000, 2542.5],
    ['INE001A07SW3', 'HDFC Bank Ltd. 7.80% NCD 2029', 'CRISIL AAA', 'Debt / Sovereign', 20.0, 200_000, 2260.0],
    ['INE020B08DW1', 'REC Ltd. 8.15% Bond 2028', 'CRISIL AA+', 'Debt / Sovereign', 15.5, 150_000, 1751.5],
    ['INE296A14F03', 'Bajaj Finance Ltd. 91D Commercial Paper', 'CRISIL - A1+', 'Debt / Sovereign', 16.0, 160_000, 1808.0],
    ['INE095A162D0', 'IndusInd Bank Ltd. Certificate of Deposit', 'CRISIL - A1+', 'Debt / Sovereign', 14.5, 145_000, 1638.5],
    ['TREPS0000001', 'TREPS / Reverse Repo', 'Cash & Equivalents', 'Cash / TREPS', 11.5, 0, 1299.5],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'DebtPortfolio');
  const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  return Buffer.isBuffer(out) ? out : Buffer.from(out);
}

export function buildDebtHoldingsZipBuffer(): Buffer {
  const xlsxBytes = new Uint8Array(buildDebtHoldingsXlsxBuffer());
  const zipped = zipSync({
    'disclosures/abakkus-debt-disclosure-31-oct-2026.xlsx': xlsxBytes,
  });
  return Buffer.from(zipped);
}

export function buildCorruptHtmlUploadBuffer(): Buffer {
  return Buffer.from(HOLDINGS_CLOUDFLARE_HTML_BUFFER);
}

function buildStockHoldings(stocks: ReadonlyArray<{
  isin: string;
  instrumentName: string;
  sector: string;
  marketCap: MarketCapTier;
  weightPct: number;
}>): StockHolding[] {
  return stocks.map((s) => ({ ...s }));
}

export const HOLDINGS_DOC_122639: FundHoldingsDocument = {
  schemeCode: 122639,
  isinGrowth: 'INF879O01027',
  schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
  amcId: 'ppfas',
  amcName: 'PPFAS Mutual Fund',
  category: 'Equity Scheme - Flexi Cap Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (PPFAS)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 98,
    totalEquityPct: 84.5,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'INE040A01034', instrumentName: 'HDFC Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 8.4 },
    { isin: 'INE090A01021', instrumentName: 'ICICI Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 7.2 },
    { isin: 'INE009A01021', instrumentName: 'Infosys Ltd.', sector: 'Information Technology', marketCap: 'Large Cap', weightPct: 6.1 },
    { isin: 'INE154A01025', instrumentName: 'ITC Ltd.', sector: 'Fast Moving Consumer Goods', marketCap: 'Large Cap', weightPct: 5.5 },
    { isin: 'INE002A01018', instrumentName: 'Reliance Industries Ltd.', sector: 'Oil Gas & Consumable Fuels', marketCap: 'Large Cap', weightPct: 5.3 },
    { isin: 'INE467B01029', instrumentName: 'Tata Consultancy Services Ltd.', sector: 'Information Technology', marketCap: 'Large Cap', weightPct: 4.8 },
    { isin: 'INE397D01024', instrumentName: 'Bharti Airtel Ltd.', sector: 'Telecommunication', marketCap: 'Large Cap', weightPct: 4.4 },
    { isin: 'INE860A01027', instrumentName: 'HCL Technologies Ltd.', sector: 'Information Technology', marketCap: 'Large Cap', weightPct: 4.3 },
    { isin: 'INE238A01034', instrumentName: 'Axis Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 3.9 },
    { isin: 'INE101A01026', instrumentName: 'Mahindra & Mahindra Ltd.', sector: 'Automobile and Auto Components', marketCap: 'Large Cap', weightPct: 3.6 },
    { isin: 'INE021A01026', instrumentName: 'Asian Paints Ltd.', sector: 'Consumer Durables', marketCap: 'Large Cap', weightPct: 3.5 },
    { isin: 'US0231351067', instrumentName: 'Alphabet Inc. (Class A)', sector: 'Global Technology', marketCap: 'Other', weightPct: 27.5 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Cash & Cash Equivalents', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 15.5 },
  ]),
};

export const HOLDINGS_DOC_118989: FundHoldingsDocument = {
  schemeCode: 118989,
  isinGrowth: 'INF179K01BB8',
  schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
  amcId: 'hdfc',
  amcName: 'HDFC Mutual Fund',
  category: 'Equity Scheme - Flexi Cap Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (HDFC)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 99,
    totalEquityPct: 92.0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'INE040A01034', instrumentName: 'HDFC Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 9.6 },
    { isin: 'INE090A01021', instrumentName: 'ICICI Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 9.1 },
    { isin: 'INE238A01034', instrumentName: 'Axis Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 8.2 },
    { isin: 'INE062A01020', instrumentName: 'State Bank of India', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 7.4 },
    { isin: 'INE397D01024', instrumentName: 'Bharti Airtel Ltd.', sector: 'Telecommunication', marketCap: 'Large Cap', weightPct: 6.5 },
    { isin: 'INE009A01021', instrumentName: 'Infosys Ltd.', sector: 'Information Technology', marketCap: 'Large Cap', weightPct: 5.8 },
    { isin: 'INE860A01027', instrumentName: 'HCL Technologies Ltd.', sector: 'Information Technology', marketCap: 'Large Cap', weightPct: 5.2 },
    { isin: 'INE018A01030', instrumentName: 'Larsen & Toubro Ltd.', sector: 'Construction', marketCap: 'Large Cap', weightPct: 5.1 },
    { isin: 'INE002A01018', instrumentName: 'Reliance Industries Ltd.', sector: 'Oil Gas & Consumable Fuels', marketCap: 'Large Cap', weightPct: 4.9 },
    { isin: 'INE585B01010', instrumentName: 'Maruti Suzuki India Ltd.', sector: 'Automobile and Auto Components', marketCap: 'Large Cap', weightPct: 4.6 },
    { isin: 'INE081A01020', instrumentName: 'Tata Steel Ltd.', sector: 'Metals & Mining', marketCap: 'Large Cap', weightPct: 4.1 },
    { isin: 'INE296A01024', instrumentName: 'Bajaj Finance Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 4.0 },
    { isin: 'INE192A01025', instrumentName: 'Tata Consumer Products Ltd.', sector: 'Fast Moving Consumer Goods', marketCap: 'Mid Cap', weightPct: 9.5 },
    { isin: 'INE326A01037', instrumentName: 'Lupin Ltd.', sector: 'Healthcare', marketCap: 'Mid Cap', weightPct: 8.0 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Net Current Assets', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 8.0 },
  ]),
};

export const HOLDINGS_STALE_DATE_DOC: FundHoldingsDocument = {
  ...HOLDINGS_DOC_122639,
  disclosureDate: '2025-01-31',
  sourceLabel: 'Stale Disclosure Check Fixture',
};

export const HOLDINGS_DOC_119092_MONEY_MARKET: FundHoldingsDocument = {
  schemeCode: 119092,
  isinGrowth: 'INF179KB1HU8',
  schemeName: 'HDFC Money Market Fund - Direct Plan - Growth Option',
  amcId: 'hdfc',
  amcName: 'HDFC Mutual Fund',
  category: 'Debt Scheme - Money Market Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (HDFC)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'IN002026Y188', instrumentName: '364 Days Tbill (MD 15/01/2027)', sector: 'Sovereign', marketCap: 'Debt / Sovereign', weightPct: 24.5 },
    { isin: 'INE296A14F03', instrumentName: 'Bajaj Finance Ltd. 91D Commercial Paper', sector: 'CRISIL - A1+', marketCap: 'Debt / Sovereign', weightPct: 28.0 },
    { isin: 'INE095A162D0', instrumentName: 'IndusInd Bank Ltd. Certificate of Deposit', sector: 'CRISIL - A1+', marketCap: 'Debt / Sovereign', weightPct: 32.5 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 15.0 },
  ]),
};

export const HOLDINGS_DOC_119824_CREDIT: FundHoldingsDocument = {
  schemeCode: 119824,
  isinGrowth: 'INF200K01UT4',
  schemeName: 'SBI MEDIUM TERM FUND - Direct Plan - Growth',
  amcId: 'sbi',
  amcName: 'SBI Mutual Fund',
  category: 'Debt Scheme - Medium Duration Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (SBI)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'IN0020240019', instrumentName: '7.10% GOI 2034', sector: 'Sovereign', marketCap: 'Debt / Sovereign', weightPct: 20.0 },
    { isin: 'INE001A07SW3', instrumentName: 'HDFC Bank Ltd. 7.80% NCD', sector: 'CRISIL AAA', marketCap: 'Debt / Sovereign', weightPct: 14.0 },
    { isin: 'INE115A07QP4', instrumentName: 'LIC Housing Finance Ltd. NCD', sector: '[ICRA]AAA', marketCap: 'Debt / Sovereign', weightPct: 12.0 },
    { isin: 'INE242A07AA1', instrumentName: 'NHAI Infrastructure Bond', sector: 'FITCH AAA(CE)', marketCap: 'Debt / Sovereign', weightPct: 10.0 },
    { isin: 'INE528G07CD2', instrumentName: 'Power Finance Corp Sec Bond', sector: 'CRISIL AAA(SO)', marketCap: 'Debt / Sovereign', weightPct: 9.0 },
    { isin: 'INE020B08DW1', instrumentName: 'REC Ltd. 8.15% Bond', sector: 'CRISIL AA+', marketCap: 'Debt / Sovereign', weightPct: 10.0 },
    { isin: 'INE134E08KL2', instrumentName: 'Shriram Finance Ltd. NCD', sector: '[ICRA]AA+', marketCap: 'Debt / Sovereign', weightPct: 8.0 },
    { isin: 'INE476A08126', instrumentName: 'Canara Bank Tier II Bond', sector: 'CARE AA-', marketCap: 'Debt / Sovereign', weightPct: 7.0 },
    { isin: 'INE752E08AB9', instrumentName: 'Piramal Enterprises Ltd. NCD', sector: '[ICRA]A-', marketCap: 'Debt / Sovereign', weightPct: 5.0 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 5.0 },
  ]),
};

export const HOLDINGS_DOC_152327_ZERODHA_CLAMPED: FundHoldingsDocument = {
  schemeCode: 152327,
  isinGrowth: 'INF0R8F01034',
  schemeName: 'Zerodha Nifty 1D Rate Liquid ETF - Direct Plan - Growth',
  amcId: 'zerodha-case',
  amcName: 'Zerodha CASE Mutual Fund',
  category: 'Debt Scheme - Liquid Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (Zerodha CASE)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'IN0020230077', instrumentName: '7.18% GOI - 24-Jul-2037', sector: 'SOVEREIGN', marketCap: 'Debt / Sovereign', weightPct: 68.5 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 31.5 },
  ]),
};

export const HOLDINGS_DOC_119062_HYBRID: FundHoldingsDocument = {
  schemeCode: 119062,
  isinGrowth: 'INF179K01AS4',
  schemeName: 'HDFC Aggressive Hybrid Fund - Direct Plan - Growth Option',
  amcId: 'hdfc',
  amcName: 'HDFC Mutual Fund',
  category: 'Hybrid Scheme - Aggressive Hybrid Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (HDFC)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 99,
    totalEquityPct: 70.0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'INE040A01034', instrumentName: 'HDFC Bank Ltd.', sector: 'Banks', marketCap: 'Other', weightPct: 55.0 },
    { isin: 'INE009A01021', instrumentName: 'Infosys Ltd.', sector: 'IT - Software', marketCap: 'Large Cap', weightPct: 15.0 },
    { isin: 'IN0020230085', instrumentName: '7.26% GOI 2033', sector: 'Sovereign', marketCap: 'Debt / Sovereign', weightPct: 20.0 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 10.0 },
  ]),
};

export const HOLDINGS_DOC_153403_TREPS_ONLY: FundHoldingsDocument = {
  schemeCode: 153403,
  isinGrowth: 'INF179KC1HA1',
  schemeName: 'HDFC NIFTY 1D Rate Liquid ETF - Growth Option',
  amcId: 'hdfc',
  amcName: 'HDFC Mutual Fund',
  category: 'Other Scheme - ETFs',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (HDFC)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 100.0 },
  ]),
};

export const HOLDINGS_DOC_120256_BANKING_PSU: FundHoldingsDocument = {
  schemeCode: 120256,
  isinGrowth: 'INF109K01Z48',
  schemeName: 'ICICI Prudential Banking and PSU Debt Fund - Direct Plan - Growth',
  amcId: 'icici-prudential',
  amcName: 'ICICI Prudential Mutual Fund',
  category: 'Debt Scheme - Banking and PSU Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (ICICI Prudential)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'IN0020240050', instrumentName: '7.18% GOI 2033', sector: 'SOV', marketCap: 'Debt / Sovereign', weightPct: 22.0 },
    { isin: 'INE134E08MN2', instrumentName: 'Power Finance Corp Ltd. NCD', sector: 'CRISIL AAA', marketCap: 'Debt / Sovereign', weightPct: 30.0 },
    { isin: 'INE020B08DZ4', instrumentName: 'REC Ltd. Sec Bond', sector: 'ICRA AAA', marketCap: 'Debt / Sovereign', weightPct: 23.0 },
    { isin: 'INE261F16AK6', instrumentName: 'NABARD Certificate of Deposit', sector: 'CRISIL A1+', marketCap: 'Debt / Sovereign', weightPct: 15.0 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 10.0 },
  ]),
};

export const HOLDINGS_DOC_119099_GILT: FundHoldingsDocument = {
  schemeCode: 119099,
  isinGrowth: 'INF740K01NN9',
  schemeName: 'DSP Gilt Fund - Direct Plan - Growth',
  amcId: 'dsp',
  amcName: 'DSP Mutual Fund',
  category: 'Debt Scheme - Gilt Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (DSP)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'IN0020230085', instrumentName: '7.26% GOI 2033', sector: 'Sovereign', marketCap: 'Debt / Sovereign', weightPct: 88.0 },
    { isin: 'TREPS0000001', instrumentName: 'TREPS / Reverse Repo', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 12.0 },
  ]),
};

export const HOLDINGS_DOC_EQUITY_FALSE_POSITIVES: FundHoldingsDocument = {
  schemeCode: 120728,
  isinGrowth: 'INF789F01554',
  schemeName: 'Mixed Equity With Tagged False Positives - Direct Plan - Growth',
  amcId: 'uti',
  amcName: 'UTI Mutual Fund',
  category: 'Equity Scheme - Flexi Cap Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (Fixture)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 98,
    totalEquityPct: 90.0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'INE040A01034', instrumentName: 'HDFC Bank Ltd.', sector: 'Financial Services', marketCap: 'Large Cap', weightPct: 60.0 },
    { isin: 'INE596F01018', instrumentName: 'PTC Industries Ltd.', sector: 'Industrial Products', marketCap: 'Debt / Sovereign', weightPct: 10.0 },
    { isin: 'INE855R01021', instrumentName: 'EQ - RADIANT CASH MANAGEMENT SERVICES LTD', sector: 'Commercial Services & Supplies', marketCap: 'Cash / TREPS', weightPct: 8.0 },
    { isin: 'US9224751084', instrumentName: 'VEEVA SYSTEMS INC', sector: 'Health Care Technology', marketCap: 'Debt / Sovereign', weightPct: 7.0 },
    { isin: 'IN801EO01011', instrumentName: 'Spectrum Electrical Industries Limited.', sector: 'Industrial Manufacturing', marketCap: 'Debt / Sovereign', weightPct: 5.0 },
    { isin: 'GSECREPO1179', instrumentName: 'Clearing Corporation of India Ltd', sector: 'Cash & Equivalents', marketCap: 'Cash / TREPS', weightPct: 4.0 },
    { isin: 'TREP02112026', instrumentName: 'TREPS 02-11-2026-2', sector: 'Sovereign', marketCap: 'Cash / TREPS', weightPct: 6.0 },
  ]),
};

export const HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF: FundHoldingsDocument = {
  schemeCode: 153442,
  isinGrowth: 'INF109KC1S89',
  schemeName: 'Debt FoF & State Guaranteed Bond Fixture - Direct Plan - Growth',
  amcId: 'icici-prudential',
  amcName: 'ICICI Prudential Mutual Fund',
  category: 'Debt Scheme - FoF',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (Fixture)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 100,
    totalEquityPct: 0,
    totalWeightPct: 100.0,
    validIsinRatio: 1.0,
    warnings: [],
  },
  holdings: buildStockHoldings([
    { isin: 'INE540P07475', instrumentName: 'U P Power Corporation Ltd ( Guaranteed By UP State Government ) **', sector: 'CRISIL A+(CE)', marketCap: 'Debt / Sovereign', weightPct: 15.0 },
    { isin: 'INE540P07999', instrumentName: 'State Corp Power Ltd ( Guaranteed By State Government )', sector: 'Other', marketCap: 'Debt / Sovereign', weightPct: 5.0 },
    { isin: 'INF109KC18O0', instrumentName: 'ICICI Prudential Nifty 10 Year Benchmark G-Sec ETF', sector: 'Capital Markets', marketCap: 'Debt / Sovereign', weightPct: 25.0 },
    { isin: 'INF174KA1IR9', instrumentName: 'Kotak Nifty SDL Apr 2032 Top 12 Equal Weight Index Fund - Direct Growth', sector: 'Mutual Fund', marketCap: 'Debt / Sovereign', weightPct: 15.0 },
    { isin: 'INF0RQ622028', instrumentName: 'CDMDF Class A2', sector: 'Other', marketCap: 'Debt / Sovereign', weightPct: 10.0 },
    { isin: 'INF789F1A538', instrumentName: 'MF UNITS UTI - CORPORATE BOND FUND', sector: '-', marketCap: 'Debt / Sovereign', weightPct: 30.0 },
  ]),
};

export const BOUTIQUE_AMC_IDS: readonly string[] = [
  'the-wealth-company',
  'abakkus',
  'choice',
  'carnelian',
  'ask',
  'lakshya',
  'monarch',
  'alphagrep',
] as const;

export const DEBT_PORTFOLIO_CSV = [
  'schemeCode,schemeName,amcName,planType,category,costValue,marketValue',
  '119092,"HDFC Money Market Fund - Direct Plan - Growth Option",HDFC Mutual Fund,Direct,Debt Scheme - Money Market Fund,150000,162500',
  '119824,"SBI MEDIUM TERM FUND - Direct Plan - Growth",SBI Mutual Fund,Direct,Debt Scheme - Medium Duration Fund,200000,224000',
  '119099,"DSP Gilt Fund - Direct Plan - Growth",DSP Mutual Fund,Direct,Debt Scheme - Gilt Fund,100000,112000',
  '120256,"ICICI Prudential Banking and PSU Debt Fund - Direct Plan - Growth",ICICI Prudential Mutual Fund,Direct,Debt Scheme - Banking and PSU Fund,140000,155000',
  '122639,"Parag Parikh Flexi Cap Fund - Direct Plan - Growth",PPFAS Mutual Fund,Direct,Equity Scheme - Flexi Cap Fund,250000,295000',
].join('\n');

export const BOUTIQUE_PORTFOLIO_CSV = [
  'schemeCode,schemeName,amcName,planType,category,costValue,marketValue',
  '990001,"Abakkus Flexi Cap Fund - Direct Plan - Growth",Abakkus Mutual Fund,Direct,Equity Scheme - Flexi Cap Fund,100000,115000',
].join('\n');

const amcStatuses: Record<string, AmcSyncStatus> = {};
AMFI_56_AMCS.forEach((amcName, idx) => {
  const amcId = amcNameToId(amcName);
  const status: AmcSyncStatus['status'] =
    idx % 14 === 13
      ? 'manual_upload_needed'
      : idx % 19 === 18
        ? 'verification_flagged'
        : idx % 3 === 0
          ? 'synced'
          : 'baseline';
  amcStatuses[amcId] = {
    amcId,
    amcName,
    latestDisclosureDate: status === 'manual_upload_needed' ? null : '2026-10-31',
    lastCheckedAt: '2026-11-27T18:35:00.000Z',
    status,
    schemeCount: idx === 0 ? 12 : 4 + (idx % 9),
    sourceUrl: `https://example-amc.in/${amcId}/disclosures`,
    notes:
      status === 'manual_upload_needed'
        ? 'Upstream portal protected; manual SEBI disclosure upload supported.'
        : 'Verified monthly SEBI portfolio disclosure.',
  };
});

export const HOLDINGS_MANIFEST_56_AMCS: HoldingsManifest = {
  version: '2.0.0',
  generatedAt: '2026-11-27T18:35:00.000Z',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  cronScheduleIst: '31 18 * * * UTC (00:01 IST)',
  amcStatuses,
  schemeIndex: {
    '122639': {
      schemeCode: 122639,
      schemeName: HOLDINGS_DOC_122639.schemeName,
      amcId: 'ppfas',
      amcName: 'PPFAS Mutual Fund',
      isinGrowth: 'INF879O01027',
      disclosureDate: HOLDINGS_DOC_122639.disclosureDate,
      equityPct: 84.5,
      holdingCount: HOLDINGS_DOC_122639.holdings.length,
      verified: true,
    },
    '118989': {
      schemeCode: 118989,
      schemeName: HOLDINGS_DOC_118989.schemeName,
      amcId: 'hdfc',
      amcName: 'HDFC Mutual Fund',
      isinGrowth: 'INF179K01BB8',
      disclosureDate: HOLDINGS_DOC_118989.disclosureDate,
      equityPct: 92.0,
      holdingCount: HOLDINGS_DOC_118989.holdings.length,
      verified: true,
    },
    '119092': {
      schemeCode: 119092,
      schemeName: HOLDINGS_DOC_119092_MONEY_MARKET.schemeName,
      amcId: 'hdfc',
      amcName: 'HDFC Mutual Fund',
      isinGrowth: HOLDINGS_DOC_119092_MONEY_MARKET.isinGrowth,
      disclosureDate: HOLDINGS_DOC_119092_MONEY_MARKET.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_119092_MONEY_MARKET.holdings.length,
      verified: true,
    },
    '119824': {
      schemeCode: 119824,
      schemeName: HOLDINGS_DOC_119824_CREDIT.schemeName,
      amcId: 'sbi',
      amcName: 'SBI Mutual Fund',
      isinGrowth: HOLDINGS_DOC_119824_CREDIT.isinGrowth,
      disclosureDate: HOLDINGS_DOC_119824_CREDIT.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_119824_CREDIT.holdings.length,
      verified: true,
    },
    '152327': {
      schemeCode: 152327,
      schemeName: HOLDINGS_DOC_152327_ZERODHA_CLAMPED.schemeName,
      amcId: 'zerodha-case',
      amcName: 'Zerodha CASE Mutual Fund',
      isinGrowth: HOLDINGS_DOC_152327_ZERODHA_CLAMPED.isinGrowth,
      disclosureDate: HOLDINGS_DOC_152327_ZERODHA_CLAMPED.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_152327_ZERODHA_CLAMPED.holdings.length,
      verified: true,
    },
    '119062': {
      schemeCode: 119062,
      schemeName: HOLDINGS_DOC_119062_HYBRID.schemeName,
      amcId: 'hdfc',
      amcName: 'HDFC Mutual Fund',
      isinGrowth: HOLDINGS_DOC_119062_HYBRID.isinGrowth,
      disclosureDate: HOLDINGS_DOC_119062_HYBRID.disclosureDate,
      equityPct: 70.0,
      holdingCount: HOLDINGS_DOC_119062_HYBRID.holdings.length,
      verified: true,
    },
    '153403': {
      schemeCode: 153403,
      schemeName: HOLDINGS_DOC_153403_TREPS_ONLY.schemeName,
      amcId: 'hdfc',
      amcName: 'HDFC Mutual Fund',
      isinGrowth: HOLDINGS_DOC_153403_TREPS_ONLY.isinGrowth,
      disclosureDate: HOLDINGS_DOC_153403_TREPS_ONLY.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_153403_TREPS_ONLY.holdings.length,
      verified: true,
    },
    '120256': {
      schemeCode: 120256,
      schemeName: HOLDINGS_DOC_120256_BANKING_PSU.schemeName,
      amcId: 'icici-prudential',
      amcName: 'ICICI Prudential Mutual Fund',
      isinGrowth: HOLDINGS_DOC_120256_BANKING_PSU.isinGrowth,
      disclosureDate: HOLDINGS_DOC_120256_BANKING_PSU.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_120256_BANKING_PSU.holdings.length,
      verified: true,
    },
    '119099': {
      schemeCode: 119099,
      schemeName: HOLDINGS_DOC_119099_GILT.schemeName,
      amcId: 'dsp',
      amcName: 'DSP Mutual Fund',
      isinGrowth: HOLDINGS_DOC_119099_GILT.isinGrowth,
      disclosureDate: HOLDINGS_DOC_119099_GILT.disclosureDate,
      equityPct: 0,
      holdingCount: HOLDINGS_DOC_119099_GILT.holdings.length,
      verified: true,
    },
    '122640': {
      schemeCode: 122640,
      schemeName: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
      amcId: 'ppfas',
      amcName: 'PPFAS Mutual Fund',
      isinGrowth: 'INF879O01019',
      disclosureDate: HOLDINGS_DOC_122639.disclosureDate,
      equityPct: 84.5,
      holdingCount: HOLDINGS_DOC_122639.holdings.length,
      verified: true,
      canonicalSchemeCode: 122639,
    },
  },
};

export const HOLDINGS_DOCS_BY_KEY: Record<string, FundHoldingsDocument> = {
  '122639': HOLDINGS_DOC_122639,
  '118989': HOLDINGS_DOC_118989,
  '119092': HOLDINGS_DOC_119092_MONEY_MARKET,
  '119824': HOLDINGS_DOC_119824_CREDIT,
  '120256': HOLDINGS_DOC_120256_BANKING_PSU,
  '119099': HOLDINGS_DOC_119099_GILT,
  '152327': HOLDINGS_DOC_152327_ZERODHA_CLAMPED,
  '119062': HOLDINGS_DOC_119062_HYBRID,
  '153403': HOLDINGS_DOC_153403_TREPS_ONLY,
};
