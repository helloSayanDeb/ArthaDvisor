import { z } from 'zod';
import type {
  AssetClass,
  AuditFinding,
  AuditSeverity,
  BucketAllocation,
  CorrelationMatrixResult,
  DiversificationSimInput,
  DiversificationSimResult,
  ElssInput,
  ElssResult,
  EndingLotSnapshot,
  FyTaxSummaryRow,
  GoalPlanInput,
  GoalPlanResult,
  LumpsumInput,
  LumpsumResult,
  MonthlySwpDetailRow,
  RiskMetricsResult,
  RollingHistogramBucket,
  RollingReturnObservation,
  RollingReturnsResult,
  SimYearlyRow,
  SipInput,
  SipResult,
  StpInput,
  StpResult,
  SwpInput,
  SwpResult,
  TrailingReturnSummary,
  XirrCashflow,
  XirrResult,
  YearlyGrowthPoint,
} from '~types/finance';
import type {
  AmcSyncStatus,
  FundHoldingsDocument,
  HoldingsManifest,
  MarketCapTier,
  OverlappingStockDetail,
  OverlapPairResult,
  StockHolding,
  VerificationSummary,
} from '~types/holdings';
import type {
  AmfiCategoriesResponse,
  AmfiCategoryScheme,
  MfNavSeriesResponse,
  MfSchemeMeta,
  MfSchemeSummary,
  NavPoint,
  OptionType,
  PlanType,
} from '~types/mf';
import type {
  CasTransaction,
  EncryptedVaultEnvelope,
  ParsedCasResult,
  PortfolioHoldingItem,
} from '~types/portfolio';

export const IsoDateSchema = z.iso.date();
export const IsoDatetimeSchema = z.iso.datetime();

// ---------------------------------------------------------------------------
// Finance schemas (src/types/finance.ts)
// ---------------------------------------------------------------------------

export const AssetClassSchema = z.enum([
  'equity',
  'debt',
  'hybrid_equity',
  'hybrid_debt',
  'gold',
]) satisfies z.ZodType<AssetClass>;

export const YearlyGrowthPointSchema = z.object({
  year: z.number().int().nonnegative(),
  invested: z.number(),
  value: z.number(),
  gains: z.number(),
  realValue: z.number().optional(),
  withdrawn: z.number().optional(),
}) satisfies z.ZodType<YearlyGrowthPoint>;

export const SipInputSchema = z.object({
  monthlyAmount: z.number().nonnegative(),
  annualReturnPct: z.number(),
  years: z.number().positive(),
  stepUpPct: z.number().optional(),
  stepUpFixedInr: z.number().optional(),
  inflationPct: z.number().optional(),
}) satisfies z.ZodType<SipInput>;

export const SipResultSchema = z.object({
  totalInvested: z.number(),
  estimatedReturns: z.number(),
  maturityValue: z.number(),
  realMaturityValue: z.number(),
  wealthMultiplier: z.number(),
  schedule: z.array(YearlyGrowthPointSchema),
}) satisfies z.ZodType<SipResult>;

export const LumpsumInputSchema = z.object({
  principal: z.number().nonnegative(),
  annualReturnPct: z.number(),
  years: z.number().positive(),
  inflationPct: z.number().optional(),
}) satisfies z.ZodType<LumpsumInput>;

export const LumpsumResultSchema = z.object({
  principal: z.number(),
  estimatedReturns: z.number(),
  maturityValue: z.number(),
  realMaturityValue: z.number(),
  schedule: z.array(YearlyGrowthPointSchema),
}) satisfies z.ZodType<LumpsumResult>;

export const SwpInputSchema = z.object({
  initialCorpus: z.number().nonnegative(),
  monthlyWithdrawal: z.number().nonnegative(),
  annualReturnPct: z.number(),
  years: z.number().positive(),
  annualStepUpPct: z.number().optional(),
}) satisfies z.ZodType<SwpInput>;

export const SwpResultSchema = z.object({
  initialCorpus: z.number(),
  totalWithdrawn: z.number(),
  finalBalance: z.number(),
  depletedYear: z.number().int().nullable(),
  depletedMonth: z.number().int().nullable(),
  schedule: z.array(YearlyGrowthPointSchema),
}) satisfies z.ZodType<SwpResult>;

export const StpInputSchema = z.object({
  sourceCorpus: z.number().nonnegative(),
  monthlyTransfer: z.number().nonnegative(),
  sourceReturnPct: z.number(),
  targetReturnPct: z.number(),
  years: z.number().positive(),
  profitTransferOnly: z.boolean().optional(),
}) satisfies z.ZodType<StpInput>;

export const StpResultSchema = z.object({
  sourceRemaining: z.number(),
  targetValue: z.number(),
  totalTransferred: z.number(),
  combinedValue: z.number(),
  schedule: z.array(
    z.object({
      year: z.number().int().nonnegative(),
      sourceBalance: z.number(),
      targetBalance: z.number(),
      transferredCumulative: z.number(),
      combinedValue: z.number(),
    })
  ),
}) satisfies z.ZodType<StpResult>;

export const GoalPlanInputSchema = z.object({
  targetAmountToday: z.number().nonnegative(),
  years: z.number().positive(),
  inflationPct: z.number(),
  expectedReturnPct: z.number(),
  existingSavings: z.number().optional(),
  stepUpPct: z.number().optional(),
}) satisfies z.ZodType<GoalPlanInput>;

export const GoalPlanResultSchema = z.object({
  inflationAdjustedTarget: z.number(),
  existingSavingsFutureValue: z.number(),
  netTargetGap: z.number(),
  requiredMonthlySip: z.number(),
  requiredStepUpInitialSip: z.number(),
  requiredLumpsumToday: z.number(),
  schedule: z.array(YearlyGrowthPointSchema),
}) satisfies z.ZodType<GoalPlanResult>;

export const ElssInputSchema = z.object({
  annualInvestment: z.number().nonnegative(),
  taxSlabPct: z.number().nonnegative(),
  expectedReturnPct: z.number(),
  years: z.number().positive(),
  includeCess: z.boolean().optional(),
}) satisfies z.ZodType<ElssInput>;

export const ElssResultSchema = z.object({
  eligible80C: z.number(),
  annualTaxSaved: z.number(),
  totalTaxSavedOverHorizon: z.number(),
  projectedCorpus: z.number(),
  effectiveReturnBoostPct: z.number(),
  lockInNote: z.string(),
}) satisfies z.ZodType<ElssResult>;

export const XirrCashflowSchema = z.object({
  date: IsoDateSchema,
  amount: z.number(),
}) satisfies z.ZodType<XirrCashflow>;

export const XirrResultSchema = z.object({
  xirrPct: z.number().nullable(),
  converged: z.boolean(),
  totalInvested: z.number(),
  totalInflows: z.number(),
  netProfit: z.number(),
  absoluteReturnPct: z.number(),
}) satisfies z.ZodType<XirrResult>;

export const RollingReturnObservationSchema = z.object({
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  cagrPct: z.number(),
}) satisfies z.ZodType<RollingReturnObservation>;

export const RollingHistogramBucketSchema = z.object({
  label: z.string(),
  minPct: z.number(),
  maxPct: z.number(),
  count: z.number().int().nonnegative(),
  sharePct: z.number(),
}) satisfies z.ZodType<RollingHistogramBucket>;

export const RollingReturnsResultSchema = z.object({
  windowYears: z.number().positive(),
  totalObservations: z.number().int().nonnegative(),
  minPct: z.number(),
  maxPct: z.number(),
  meanPct: z.number(),
  medianPct: z.number(),
  stdDevPct: z.number(),
  negativePct: z.number(),
  above8Pct: z.number(),
  above12Pct: z.number(),
  above15Pct: z.number(),
  observations: z.array(RollingReturnObservationSchema),
  histogram: z.array(RollingHistogramBucketSchema),
}) satisfies z.ZodType<RollingReturnsResult>;

export const RiskMetricsResultSchema = z.object({
  annualizedReturnPct: z.number(),
  annualizedVolatilityPct: z.number(),
  downsideDeviationPct: z.number(),
  sharpeRatio: z.number(),
  sortinoRatio: z.number(),
  maxDrawdownPct: z.number(),
  maxDrawdownPeakDate: IsoDateSchema,
  maxDrawdownTroughDate: IsoDateSchema,
  recoveryDays: z.number().int().nullable(),
  alphaPct: z.number().nullable(),
  beta: z.number().nullable(),
  rSquared: z.number().nullable(),
  upCapturePct: z.number().nullable(),
  downCapturePct: z.number().nullable(),
  drawdownSeries: z.array(
    z.object({
      date: IsoDateSchema,
      drawdownPct: z.number(),
    })
  ),
}) satisfies z.ZodType<RiskMetricsResult>;

export const TrailingReturnSummarySchema = z.object({
  return1M: z.number().nullable(),
  return3M: z.number().nullable(),
  return6M: z.number().nullable(),
  return1Y: z.number().nullable(),
  return3Y: z.number().nullable(),
  return5Y: z.number().nullable(),
  return10Y: z.number().nullable(),
  returnInception: z.number().nullable(),
  startDate: IsoDateSchema,
  endDate: IsoDateSchema,
  latestNav: z.number(),
}) satisfies z.ZodType<TrailingReturnSummary>;

export const CorrelationMatrixResultSchema = z.object({
  schemeCodes: z.array(z.number().int().positive()),
  schemeNames: z.array(z.string()),
  matrix: z.array(z.array(z.number())),
  overlappingDays: z.number().int().nonnegative(),
}) satisfies z.ZodType<CorrelationMatrixResult>;

export const BucketAllocationSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  assetClass: AssetClassSchema,
  allocationPct: z.number(),
  expectedReturnPct: z.number(),
  purchasedBeforeApr2023: z.boolean().optional(),
}) satisfies z.ZodType<BucketAllocation>;

export const DiversificationSimInputSchema = z.object({
  startDate: IsoDateSchema,
  swpStartDate: IsoDateSchema,
  initialAmount: z.number().positive(),
  simulationYears: z.number().int().positive(),
  buckets: z.array(BucketAllocationSchema).min(1),
  enableSwp: z.boolean(),
  initialMonthlySwp: z.number().nonnegative(),
  annualSwpIncreasePct: z.number(),
  swpSourceOrder: z.enum(['debt_first', 'proportional', 'rebalance_equity_to_debt']),
  annualRebalance: z.boolean(),
  investorSlabRatePct: z.number(),
  includeCess: z.boolean(),
  equityLtcgExemptionInr: z.number(),
  taxPaymentMode: z.enum(['external_cash', 'from_portfolio']).optional(),
}) satisfies z.ZodType<DiversificationSimInput>;

export const SimYearlyRowSchema = z.object({
  year: z.number().int().nonnegative(),
  calendarEndDate: IsoDateSchema,
  bucketBalances: z.record(z.string(), z.number()),
  debtTotal: z.number(),
  equityTotal: z.number(),
  otherTotal: z.number(),
  annualSwp: z.number(),
  annualTax: z.number(),
  grossPortfolioValue: z.number(),
  postTaxCumulativeValue: z.number(),
}) satisfies z.ZodType<SimYearlyRow>;

export const FyTaxSummaryRowSchema = z.object({
  financialYear: z.string().min(1),
  totalWithdrawals: z.number(),
  totalCapitalGains: z.number(),
  ltcgGains: z.number(),
  stcgGains: z.number(),
  slabGains: z.number(),
  ltcgExemptionUsed: z.number(),
  ltcgTax: z.number(),
  stcgTax: z.number(),
  slabTax: z.number(),
  totalTax: z.number(),
}) satisfies z.ZodType<FyTaxSummaryRow>;

export const MonthlySwpDetailRowSchema = z.object({
  year: z.number().int().nonnegative(),
  date: IsoDateSchema,
  financialYear: z.string().min(1),
  bucketLabel: z.string().min(1),
  amount: z.number(),
  holdingMonths: z.number(),
  taxCategory: z.enum(['LTCG (12.5%)', 'STCG (20%)', 'SLAB RATE', 'EXEMPT']),
  capitalGains: z.number(),
  taxRatePct: z.number(),
  taxAmount: z.number(),
}) satisfies z.ZodType<MonthlySwpDetailRow>;

export const AuditSeveritySchema = z.enum([
  'critical',
  'warning',
  'opportunity',
  'pass',
]) satisfies z.ZodType<AuditSeverity>;

export const AuditFindingSchema = z.object({
  id: z.string().min(1),
  severity: AuditSeveritySchema,
  code: z.string().min(1),
  title: z.string().min(1),
  detail: z.string(),
  metricLabel: z.string().optional(),
  recommendation: z.string(),
}) satisfies z.ZodType<AuditFinding>;

export const EndingLotSnapshotSchema = z.object({
  bucketId: z.string().min(1),
  bucketLabel: z.string().min(1),
  assetClass: AssetClassSchema,
  purchaseDate: IsoDateSchema,
  units: z.number(),
  costPerUnit: z.number(),
  currentNav: z.number(),
  currentValue: z.number(),
  unrealizedGain: z.number(),
  holdingMonths: z.number(),
  grandfatheredPreApr2023: z.boolean(),
  taxStatus: z.enum(['LTCG (12.5%)', 'STCG (20%)', 'SLAB RATE']),
}) satisfies z.ZodType<EndingLotSnapshot>;

export const DiversificationSimResultSchema = z.object({
  yearlyRows: z.array(SimYearlyRowSchema),
  fyTaxRows: z.array(FyTaxSummaryRowSchema),
  swpDetailsByYear: z.record(z.number().int(), z.array(MonthlySwpDetailRowSchema)),
  finalPortfolioValue: z.number(),
  totalSwpWithdrawn: z.number(),
  totalTaxesPaid: z.number(),
  totalCapitalGains: z.number(),
  netAfterTaxWealth: z.number(),
  cumulativeNetWealth: z.number().optional(),
  endingLots: z.array(EndingLotSnapshotSchema).optional(),
  swpDepleted: z.boolean(),
  auditFindings: z.array(AuditFindingSchema),
}) satisfies z.ZodType<DiversificationSimResult>;

// ---------------------------------------------------------------------------
// Holdings schemas (src/types/holdings.ts)
// ---------------------------------------------------------------------------

export const MarketCapTierSchema = z.enum([
  'Large Cap',
  'Mid Cap',
  'Small Cap',
  'Debt / Sovereign',
  'Cash / TREPS',
  'Other',
]) satisfies z.ZodType<MarketCapTier>;

export const StockHoldingSchema = z.object({
  isin: z.string().min(1),
  instrumentName: z.string().min(1),
  sector: z.string().min(1),
  marketCap: MarketCapTierSchema,
  weightPct: z.number(),
  quantity: z.number().optional(),
  marketValueLakhs: z.number().optional(),
}) satisfies z.ZodType<StockHolding>;

export const VerificationSummarySchema = z.object({
  passed: z.boolean(),
  score: z.number(),
  totalEquityPct: z.number(),
  totalWeightPct: z.number(),
  validIsinRatio: z.number(),
  warnings: z.array(z.string()),
}) satisfies z.ZodType<VerificationSummary>;

export const FundHoldingsDocumentSchema = z.object({
  schemeCode: z.number().int().positive(),
  isinGrowth: z.string().nullable().optional(),
  schemeName: z.string().min(1),
  amcId: z.string().min(1),
  amcName: z.string().min(1),
  category: z.string().min(1),
  disclosureDate: IsoDateSchema,
  sourceLabel: z.string().min(1),
  lastCheckedAt: IsoDatetimeSchema,
  verification: VerificationSummarySchema,
  holdings: z.array(StockHoldingSchema),
}) satisfies z.ZodType<FundHoldingsDocument>;

export const AmcSyncStatusSchema = z.object({
  amcId: z.string().min(1),
  amcName: z.string().min(1),
  latestDisclosureDate: IsoDateSchema.nullable(),
  lastCheckedAt: IsoDatetimeSchema,
  status: z.enum(['synced', 'baseline', 'manual_upload_needed', 'verification_flagged']),
  schemeCount: z.number().int().nonnegative(),
  sourceUrl: z.string(),
  notes: z.string(),
}) satisfies z.ZodType<AmcSyncStatus>;

export const HoldingsManifestSchema = z.object({
  version: z.string().min(1),
  generatedAt: IsoDatetimeSchema,
  lastCheckedAt: IsoDatetimeSchema,
  cronScheduleIst: z.string().min(1),
  amcStatuses: z.record(z.string(), AmcSyncStatusSchema),
  schemeIndex: z.record(
    z.string(),
    z.object({
      schemeCode: z.number().int().positive(),
      schemeName: z.string().min(1),
      amcId: z.string().min(1),
      amcName: z.string().min(1),
      isinGrowth: z.string().nullable().optional(),
      disclosureDate: IsoDateSchema,
      equityPct: z.number(),
      holdingCount: z.number().int().nonnegative(),
      verified: z.boolean(),
      canonicalSchemeCode: z.number().int().positive().optional(),
    })
  ),
}) satisfies z.ZodType<HoldingsManifest>;

export const OverlappingStockDetailSchema = z.object({
  isin: z.string().min(1),
  instrumentName: z.string().min(1),
  sector: z.string().min(1),
  weightA: z.number(),
  weightB: z.number(),
  overlapWeight: z.number(),
}) satisfies z.ZodType<OverlappingStockDetail>;

export const OverlapPairResultSchema = z.object({
  schemeCodeA: z.number().int().positive(),
  schemeNameA: z.string().min(1),
  schemeCodeB: z.number().int().positive(),
  schemeNameB: z.string().min(1),
  overlapPct: z.number(),
  commonStockCount: z.number().int().nonnegative(),
  disclosureDateA: IsoDateSchema,
  disclosureDateB: IsoDateSchema,
  commonStocks: z.array(OverlappingStockDetailSchema),
}) satisfies z.ZodType<OverlapPairResult>;

// ---------------------------------------------------------------------------
// Mutual Fund schemas (src/types/mf.ts)
// ---------------------------------------------------------------------------

export const PlanTypeSchema = z.enum([
  'Direct',
  'Regular',
  'Unknown',
]) satisfies z.ZodType<PlanType>;

export const OptionTypeSchema = z.enum([
  'Growth',
  'IDCW',
  'Other',
]) satisfies z.ZodType<OptionType>;

export const MfSchemeSummarySchema = z.object({
  schemeCode: z.number().int().positive(),
  schemeName: z.string().min(1),
  planType: PlanTypeSchema,
  optionType: OptionTypeSchema,
  amcName: z.string().optional(),
  category: z.string().optional(),
  isinGrowth: z.string().nullable().optional(),
  latestNav: z.number().optional(),
  latestDate: z.string().optional(),
}) satisfies z.ZodType<MfSchemeSummary>;

export const MfSchemeMetaSchema = z.object({
  fund_house: z.string(),
  scheme_type: z.string(),
  scheme_category: z.string(),
  scheme_code: z.number().int().positive(),
  scheme_name: z.string().min(1),
  isin_growth: z.string().nullable(),
  isin_div_reinvestment: z.string().nullable(),
}) satisfies z.ZodType<MfSchemeMeta>;

export const NavPointSchema = z.object({
  date: IsoDateSchema,
  rawDate: z.string().regex(/^\d{2}-\d{2}-\d{4}$/),
  nav: z.number().positive(),
}) satisfies z.ZodType<NavPoint>;

export const MfNavSeriesResponseSchema = z.object({
  meta: MfSchemeMetaSchema,
  navSeries: z.array(NavPointSchema),
  fetchedAt: IsoDatetimeSchema,
  stale: z.boolean(),
}) satisfies z.ZodType<MfNavSeriesResponse>;

export const AmfiCategorySchemeSchema = z.object({
  schemeCode: z.number().int().positive(),
  isinGrowth: z.string().nullable(),
  schemeName: z.string().min(1),
  amcName: z.string().min(1),
  category: z.string().min(1),
  nav: z.number().positive(),
  navDate: z.string().min(1),
  planType: PlanTypeSchema,
  optionType: OptionTypeSchema,
}) satisfies z.ZodType<AmfiCategoryScheme>;

export const AmfiCategoriesResponseSchema = z.object({
  categories: z.array(z.string()),
  schemesByCategory: z.record(z.string(), z.array(AmfiCategorySchemeSchema)),
  totalSchemes: z.number().int().nonnegative(),
  fetchedAt: IsoDatetimeSchema,
}) satisfies z.ZodType<AmfiCategoriesResponse>;

// ---------------------------------------------------------------------------
// Portfolio & Ephemeral Vault schemas (src/types/portfolio.ts)
// ---------------------------------------------------------------------------

export const CasTransactionSchema = z.object({
  date: IsoDateSchema,
  description: z.string(),
  type: z.enum([
    'PURCHASE',
    'SIP',
    'SWITCH_IN',
    'REDEMPTION',
    'SWITCH_OUT',
    'DIVIDEND',
    'OTHER',
  ]),
  amount: z.number(),
  units: z.number(),
  nav: z.number(),
  balanceUnits: z.number(),
}) satisfies z.ZodType<CasTransaction>;

export const PortfolioHoldingItemSchema = z.object({
  id: z.string().min(1),
  folioNumber: z.string(),
  schemeCode: z.number().int().positive().nullable(),
  isin: z.string().nullable(),
  schemeName: z.string().min(1),
  amcName: z.string(),
  planType: PlanTypeSchema,
  category: z.string(),
  units: z.number(),
  nav: z.number(),
  navDate: z.string(),
  costValue: z.number(),
  marketValue: z.number(),
  xirrPct: z.number().nullable(),
  transactions: z.array(CasTransactionSchema),
}) satisfies z.ZodType<PortfolioHoldingItem>;

export const ParsedCasResultSchema = z.object({
  investorName: z.string().nullable(),
  statementPeriod: z.string().nullable(),
  sourceFormat: z.enum([
    'CAMS_KFINTECH_DETAILED',
    'CAMS_KFINTECH_SUMMARY',
    'CSV_JSON',
    'MANUAL',
  ]),
  holdings: z.array(PortfolioHoldingItemSchema),
  warnings: z.array(z.string()),
  parsedAt: IsoDatetimeSchema,
}) satisfies z.ZodType<ParsedCasResult>;

const RsaOtherPrimesInfoSchema = z.object({
  d: z.string().optional(),
  r: z.string().optional(),
  t: z.string().optional(),
}) satisfies z.ZodType<RsaOtherPrimesInfo>;

export const JsonWebKeySchema = z.object({
  alg: z.string().optional(),
  crv: z.string().optional(),
  d: z.string().optional(),
  dp: z.string().optional(),
  dq: z.string().optional(),
  e: z.string().optional(),
  ext: z.boolean().optional(),
  k: z.string().optional(),
  key_ops: z.array(z.string()).optional(),
  kty: z.string().optional(),
  n: z.string().optional(),
  oth: z.array(RsaOtherPrimesInfoSchema).optional(),
  p: z.string().optional(),
  q: z.string().optional(),
  qi: z.string().optional(),
  use: z.string().optional(),
  x: z.string().optional(),
  y: z.string().optional(),
}) satisfies z.ZodType<JsonWebKey>;

export const EncryptedVaultEnvelopeSchema = z.object({
  version: z.literal(1),
  algorithm: z.literal('AES-GCM'),
  ivBase64: z.string().min(1),
  ciphertextBase64: z.string().min(1),
  pinProtected: z.boolean(),
  saltBase64: z.string().optional(),
  ephemeralJwk: JsonWebKeySchema.optional(),
  lastActivityAt: z.number(),
  expiresAt: z.number(),
}) satisfies z.ZodType<EncryptedVaultEnvelope>;

// ---------------------------------------------------------------------------
// HTTP API Route Envelopes (PROJECT.md § Interface Contracts)
// ---------------------------------------------------------------------------

export interface MfSearchResponse {
  query: string;
  results: MfSchemeSummary[];
}

export const MfSearchResponseSchema = z.object({
  query: z.string(),
  results: z.array(MfSchemeSummarySchema),
}) satisfies z.ZodType<MfSearchResponse>;

export interface HoldingsAmcGroupResponse {
  amcId: string;
  disclosureDate: string;
  schemes: FundHoldingsDocument[];
}

export const HoldingsAmcGroupResponseSchema = z.object({
  amcId: z.string().min(1),
  disclosureDate: IsoDateSchema,
  schemes: z.array(FundHoldingsDocumentSchema),
}) satisfies z.ZodType<HoldingsAmcGroupResponse>;

export type HoldingsLookupResponse = FundHoldingsDocument | HoldingsAmcGroupResponse;

export const HoldingsLookupResponseSchema = z.union([
  FundHoldingsDocumentSchema,
  HoldingsAmcGroupResponseSchema,
]) satisfies z.ZodType<HoldingsLookupResponse>;

export interface CronSyncResponse {
  ok: boolean;
  syncedAt: string;
  dryRun?: boolean;
  amcCount: number;
  statusCounts?: Record<string, number>;
}

export const CronSyncResponseSchema = z.object({
  ok: z.boolean(),
  syncedAt: IsoDatetimeSchema,
  dryRun: z.boolean().optional(),
  amcCount: z.number().int().nonnegative(),
  statusCounts: z.record(z.string(), z.number().int().nonnegative()).optional(),
}) satisfies z.ZodType<CronSyncResponse>;

export interface ApiErrorResponse {
  error: string;
}

export const ApiErrorResponseSchema = z.object({
  error: z.string().min(1),
}) satisfies z.ZodType<ApiErrorResponse>;
