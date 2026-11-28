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
  },
};

export const HOLDINGS_DOCS_BY_KEY: Record<string, FundHoldingsDocument> = {
  '122639': HOLDINGS_DOC_122639,
  '118989': HOLDINGS_DOC_118989,
};
