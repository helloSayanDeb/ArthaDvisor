export type AssetClass = 'equity' | 'debt' | 'hybrid_equity' | 'hybrid_debt' | 'gold';

export interface YearlyGrowthPoint {
  year: number;
  invested: number;
  value: number;
  gains: number;
  realValue?: number;
  withdrawn?: number;
}

export interface SipInput {
  monthlyAmount: number;
  annualReturnPct: number;
  years: number;
  stepUpPct?: number;
  stepUpFixedInr?: number;
  inflationPct?: number;
}

export interface SipResult {
  totalInvested: number;
  estimatedReturns: number;
  maturityValue: number;
  realMaturityValue: number;
  wealthMultiplier: number;
  schedule: YearlyGrowthPoint[];
}

export interface LumpsumInput {
  principal: number;
  annualReturnPct: number;
  years: number;
  inflationPct?: number;
}

export interface LumpsumResult {
  principal: number;
  estimatedReturns: number;
  maturityValue: number;
  realMaturityValue: number;
  schedule: YearlyGrowthPoint[];
}

export interface SwpInput {
  initialCorpus: number;
  monthlyWithdrawal: number;
  annualReturnPct: number;
  years: number;
  annualStepUpPct?: number;
}

export interface SwpResult {
  initialCorpus: number;
  totalWithdrawn: number;
  finalBalance: number;
  depletedYear: number | null;
  depletedMonth: number | null;
  schedule: YearlyGrowthPoint[];
}

export interface StpInput {
  sourceCorpus: number;
  monthlyTransfer: number;
  sourceReturnPct: number;
  targetReturnPct: number;
  years: number;
  profitTransferOnly?: boolean;
}

export interface StpResult {
  sourceRemaining: number;
  targetValue: number;
  totalTransferred: number;
  combinedValue: number;
  schedule: Array<{
    year: number;
    sourceBalance: number;
    targetBalance: number;
    transferredCumulative: number;
    combinedValue: number;
  }>;
}

export interface GoalPlanInput {
  targetAmountToday: number;
  years: number;
  inflationPct: number;
  expectedReturnPct: number;
  existingSavings?: number;
  stepUpPct?: number;
}

export interface GoalPlanResult {
  inflationAdjustedTarget: number;
  existingSavingsFutureValue: number;
  netTargetGap: number;
  requiredMonthlySip: number;
  requiredStepUpInitialSip: number;
  requiredLumpsumToday: number;
  schedule: YearlyGrowthPoint[];
}

export interface ElssInput {
  annualInvestment: number;
  taxSlabPct: number;
  expectedReturnPct: number;
  years: number;
  includeCess?: boolean;
}

export interface ElssResult {
  eligible80C: number;
  annualTaxSaved: number;
  totalTaxSavedOverHorizon: number;
  projectedCorpus: number;
  effectiveReturnBoostPct: number;
  lockInNote: string;
}

export interface XirrCashflow {
  date: string; // YYYY-MM-DD
  amount: number; // negative = outflow/investment, positive = inflow/redemption/valuation
}

export interface XirrResult {
  xirrPct: number | null;
  converged: boolean;
  totalInvested: number;
  totalInflows: number;
  netProfit: number;
  absoluteReturnPct: number;
}

export interface RollingReturnObservation {
  startDate: string;
  endDate: string;
  cagrPct: number;
}

export interface RollingHistogramBucket {
  label: string;
  minPct: number;
  maxPct: number;
  count: number;
  sharePct: number;
}

export interface RollingReturnsResult {
  windowYears: number;
  totalObservations: number;
  minPct: number;
  maxPct: number;
  meanPct: number;
  medianPct: number;
  stdDevPct: number;
  negativePct: number;
  above8Pct: number;
  above12Pct: number;
  above15Pct: number;
  observations: RollingReturnObservation[];
  histogram: RollingHistogramBucket[];
}

export interface RiskMetricsResult {
  annualizedReturnPct: number;
  annualizedVolatilityPct: number;
  downsideDeviationPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  maxDrawdownPeakDate: string;
  maxDrawdownTroughDate: string;
  recoveryDays: number | null;
  alphaPct: number | null;
  beta: number | null;
  rSquared: number | null;
  upCapturePct: number | null;
  downCapturePct: number | null;
  drawdownSeries: Array<{ date: string; drawdownPct: number }>;
}

export interface TrailingReturnSummary {
  return1M: number | null;
  return3M: number | null;
  return6M: number | null;
  return1Y: number | null;
  return3Y: number | null;
  return5Y: number | null;
  return10Y: number | null;
  returnInception: number | null;
  startDate: string;
  endDate: string;
  latestNav: number;
}

export interface CorrelationMatrixResult {
  schemeCodes: number[];
  schemeNames: string[];
  matrix: number[][];
  overlappingDays: number;
}

export interface BucketAllocation {
  id: string;
  label: string;
  assetClass: AssetClass;
  allocationPct: number;
  expectedReturnPct: number;
  purchasedBeforeApr2023?: boolean;
}

export interface DiversificationSimInput {
  startDate: string; // YYYY-MM-DD
  swpStartDate: string; // YYYY-MM-DD
  initialAmount: number;
  simulationYears: number;
  buckets: BucketAllocation[];
  enableSwp: boolean;
  initialMonthlySwp: number;
  annualSwpIncreasePct: number;
  swpSourceOrder: 'debt_first' | 'proportional' | 'rebalance_equity_to_debt';
  annualRebalance: boolean;
  investorSlabRatePct: number;
  includeCess: boolean;
  equityLtcgExemptionInr: number;
  taxPaymentMode?: 'external_cash' | 'from_portfolio';
}

export interface SimYearlyRow {
  year: number;
  calendarEndDate: string;
  bucketBalances: Record<string, number>;
  debtTotal: number;
  equityTotal: number;
  otherTotal: number;
  annualSwp: number;
  annualTax: number;
  grossPortfolioValue: number;
  postTaxCumulativeValue: number;
}

export interface FyTaxSummaryRow {
  financialYear: string;
  totalWithdrawals: number;
  totalCapitalGains: number;
  ltcgGains: number;
  stcgGains: number;
  slabGains: number;
  ltcgExemptionUsed: number;
  ltcgTax: number;
  stcgTax: number;
  slabTax: number;
  totalTax: number;
}

export interface MonthlySwpDetailRow {
  year: number;
  date: string;
  financialYear: string;
  bucketLabel: string;
  amount: number;
  holdingMonths: number;
  taxCategory: 'LTCG (12.5%)' | 'STCG (20%)' | 'SLAB RATE' | 'EXEMPT';
  capitalGains: number;
  taxRatePct: number;
  taxAmount: number;
}

export interface EndingLotSnapshot {
  bucketId: string;
  bucketLabel: string;
  assetClass: AssetClass;
  purchaseDate: string;
  units: number;
  costPerUnit: number;
  currentNav: number;
  currentValue: number;
  unrealizedGain: number;
  holdingMonths: number;
  grandfatheredPreApr2023: boolean;
  taxStatus: 'LTCG (12.5%)' | 'STCG (20%)' | 'SLAB RATE';
}

export interface DiversificationSimResult {
  yearlyRows: SimYearlyRow[];
  fyTaxRows: FyTaxSummaryRow[];
  swpDetailsByYear: Record<number, MonthlySwpDetailRow[]>;
  finalPortfolioValue: number;
  totalSwpWithdrawn: number;
  totalTaxesPaid: number;
  totalCapitalGains: number;
  netAfterTaxWealth: number;
  cumulativeNetWealth?: number;
  endingLots?: EndingLotSnapshot[];
  swpDepleted: boolean;
  auditFindings: AuditFinding[];
}

export type AuditSeverity = 'critical' | 'warning' | 'opportunity' | 'pass';

export interface AuditFinding {
  id: string;
  severity: AuditSeverity;
  code: string;
  title: string;
  detail: string;
  metricLabel?: string;
  recommendation: string;
}
