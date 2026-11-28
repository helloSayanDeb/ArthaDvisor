import type { FundHoldingsDocument } from '@/types/holdings';

export interface CasTransaction {
  date: string; // YYYY-MM-DD
  description: string;
  type: 'PURCHASE' | 'SIP' | 'SWITCH_IN' | 'REDEMPTION' | 'SWITCH_OUT' | 'DIVIDEND' | 'OTHER';
  amount: number;
  units: number;
  nav: number;
  balanceUnits: number;
}

export interface PortfolioHoldingItem {
  id: string;
  folioNumber: string;
  schemeCode: number | null;
  isin: string | null;
  schemeName: string;
  amcName: string;
  planType: 'Direct' | 'Regular' | 'Unknown';
  category: string;
  units: number;
  nav: number;
  navDate: string;
  costValue: number;
  marketValue: number;
  xirrPct: number | null;
  transactions: CasTransaction[];
}

export interface ParsedCasResult {
  investorName: string | null;
  statementPeriod: string | null;
  sourceFormat: 'CAMS_KFINTECH_DETAILED' | 'CAMS_KFINTECH_SUMMARY' | 'CSV_JSON' | 'MANUAL';
  holdings: PortfolioHoldingItem[];
  warnings: string[];
  parsedAt: string;
}

export interface EncryptedVaultEnvelope {
  version: 1;
  algorithm: 'AES-GCM';
  ivBase64: string;
  ciphertextBase64: string;
  pinProtected: boolean;
  saltBase64?: string;
  lastActivityAt: number;
  expiresAt: number;
}

export interface EncryptedVaultPayload {
  holdings: PortfolioHoldingItem[];
  investorName: string | null;
  statementPeriod: string | null;
  disclosureDocs?: FundHoldingsDocument[];
}
