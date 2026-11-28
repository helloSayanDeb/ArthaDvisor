export type MarketCapTier = 'Large Cap' | 'Mid Cap' | 'Small Cap' | 'Debt / Sovereign' | 'Cash / TREPS' | 'Other';

export interface StockHolding {
  isin: string;
  instrumentName: string;
  sector: string;
  marketCap: MarketCapTier;
  weightPct: number;
  quantity?: number;
  marketValueLakhs?: number;
}

export interface VerificationSummary {
  passed: boolean;
  score: number;
  totalEquityPct: number;
  totalWeightPct: number;
  validIsinRatio: number;
  warnings: string[];
}

export interface FundHoldingsDocument {
  schemeCode: number;
  isinGrowth?: string | null;
  schemeName: string;
  amcId: string;
  amcName: string;
  category: string;
  disclosureDate: string; // YYYY-MM-DD
  sourceLabel: string;
  lastCheckedAt: string; // ISO string
  verification: VerificationSummary;
  holdings: StockHolding[];
}

export interface AmcSyncStatus {
  amcId: string;
  amcName: string;
  latestDisclosureDate: string | null;
  lastCheckedAt: string;
  status: 'synced' | 'baseline' | 'manual_upload_needed' | 'verification_flagged';
  schemeCount: number;
  sourceUrl: string;
  notes: string;
}

export interface HoldingsManifest {
  version: string;
  generatedAt: string;
  lastCheckedAt: string;
  cronScheduleIst: string;
  amcStatuses: Record<string, AmcSyncStatus>;
  schemeIndex: Record<
    string,
    {
      schemeCode: number;
      schemeName: string;
      amcId: string;
      amcName: string;
      isinGrowth?: string | null;
      disclosureDate: string;
      equityPct: number;
      holdingCount: number;
      verified: boolean;
      canonicalSchemeCode?: number;
    }
  >;
}

export interface OverlappingStockDetail {
  isin: string;
  instrumentName: string;
  sector: string;
  weightA: number;
  weightB: number;
  overlapWeight: number;
}

export interface OverlapPairResult {
  schemeCodeA: number;
  schemeNameA: string;
  schemeCodeB: number;
  schemeNameB: string;
  overlapPct: number;
  commonStockCount: number;
  disclosureDateA: string;
  disclosureDateB: string;
  commonStocks: OverlappingStockDetail[];
}
