export type PlanType = 'Direct' | 'Regular' | 'Unknown';
export type OptionType = 'Growth' | 'IDCW' | 'Other';
export type FundSegment = 'MF' | 'SIF';

export interface MfSchemeSummary {
  schemeCode: number;
  schemeName: string;
  planType: PlanType;
  optionType: OptionType;
  amcName?: string;
  legalAmcName?: string;
  category?: string;
  isinGrowth?: string | null;
  latestNav?: number;
  latestDate?: string;
  segment?: FundSegment;
  sifCode?: string | null;
  launchDate?: string | null;
  minInvestment?: string | null;
  active?: boolean;
}

export interface MfSchemeMeta {
  fund_house: string;
  scheme_type: string;
  scheme_category: string;
  scheme_code: number;
  scheme_name: string;
  isin_growth: string | null;
  isin_div_reinvestment: string | null;
  sif_code?: string | null;
  segment?: FundSegment;
  launch_date?: string | null;
  min_investment?: string | null;
}

export interface NavPoint {
  /** ISO YYYY-MM-DD */
  date: string;
  /** Original DD-MM-YYYY string from upstream */
  rawDate: string;
  nav: number;
}

export interface MfNavSeriesResponse {
  meta: MfSchemeMeta;
  navSeries: NavPoint[];
  fetchedAt: string;
  stale: boolean;
}

export interface AmfiCategoryScheme {
  schemeCode: number;
  isinGrowth: string | null;
  schemeName: string;
  amcName: string;
  legalAmcName?: string;
  category: string;
  nav: number;
  navDate: string;
  planType: PlanType;
  optionType: OptionType;
  segment?: FundSegment;
  sifCode?: string | null;
}

export interface AmfiCategoriesResponse {
  categories: string[];
  schemesByCategory: Record<string, AmfiCategoryScheme[]>;
  totalSchemes: number;
  fetchedAt: string;
}

export interface AmcDirectoryEntry {
  id: string;
  legalName: string;
  shortName: string;
  segment: FundSegment;
  mfId: string | null;
  sifId: number | null;
  factsheetUrl: string;
  disclosuresUrl: string;
  schemeCount?: number;
  sifSchemeCount?: number;
}
