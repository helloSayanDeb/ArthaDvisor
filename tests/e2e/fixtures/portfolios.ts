import type {
  DiversificationSimInput,
  ElssInput,
  GoalPlanInput,
  SipInput,
} from '~types/finance';
import type { PortfolioHoldingItem } from '~types/portfolio';

export const VALID_PORTFOLIO_CSV = [
  'schemeCode,schemeName,folioNumber,isin,amcName,planType,category,units,nav,navDate,costValue,marketValue',
  '122639,"Parag Parikh Flexi Cap Fund - Direct Plan - Growth",12345678/90,INF879O01027,PPFAS Mutual Fund,Direct,Equity Scheme - Flexi Cap Fund,983.931,89.00,2026-10-31,75000,87569.86',
  '118989,"HDFC Flexi Cap Fund - Direct Plan - Growth",99887766/12,INF179K01BB8,HDFC Mutual Fund,Direct,Equity Scheme - Flexi Cap Fund,116.667,1875.00,2026-10-31,180000,218750.63',
  '120716,"UTI Nifty 50 Index Fund - Direct Plan - Growth",33445566/01,INF789F01XA0,UTI Mutual Fund,Direct,Other Scheme - Index Funds,520.000,165.40,2026-10-31,72000,86008.00',
].join('\n');

export const INVALID_PORTFOLIO_CSV = [
  'schemeName,units',
  'Broken Fund Only Two Columns,not-a-number',
  '"Unclosed Quote Row,100',
].join('\n');

export const OVERLAPPING_PORTFOLIO_ITEMS: PortfolioHoldingItem[] = [
  {
    id: 'hold-122639',
    folioNumber: '12345678/90',
    schemeCode: 122639,
    isin: 'INF879O01027',
    schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    amcName: 'PPFAS Mutual Fund',
    planType: 'Direct',
    category: 'Equity Scheme - Flexi Cap Fund',
    units: 983.931,
    nav: 89.0,
    navDate: '2026-10-31',
    costValue: 75_000,
    marketValue: 87_569.86,
    xirrPct: 16.4,
    transactions: [
      {
        date: '2025-01-05',
        description: 'SIP Purchase',
        type: 'SIP',
        amount: 25_000,
        units: 312.5,
        nav: 80.0,
        balanceUnits: 312.5,
      },
    ],
  },
  {
    id: 'hold-118989',
    folioNumber: '99887766/12',
    schemeCode: 118989,
    isin: 'INF179K01BB8',
    schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
    amcName: 'HDFC Mutual Fund',
    planType: 'Direct',
    category: 'Equity Scheme - Flexi Cap Fund',
    units: 116.667,
    nav: 1_875.0,
    navDate: '2026-10-31',
    costValue: 180_000,
    marketValue: 218_750.63,
    xirrPct: 15.1,
    transactions: [],
  },
  {
    id: 'hold-120716',
    folioNumber: '33445566/01',
    schemeCode: 120716,
    isin: 'INF789F01XA0',
    schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    amcName: 'UTI Mutual Fund',
    planType: 'Direct',
    category: 'Other Scheme - Index Funds',
    units: 520.0,
    nav: 165.4,
    navDate: '2026-10-31',
    costValue: 72_000,
    marketValue: 86_008.0,
    xirrPct: 13.2,
    transactions: [],
  },
];

export const VALID_PORTFOLIO_JSON: string = JSON.stringify(
  {
    investorName: 'Aarav Mehta',
    statementPeriod: '2024-04-01 to 2026-10-31',
    sourceFormat: 'CSV_JSON',
    holdings: OVERLAPPING_PORTFOLIO_ITEMS,
    warnings: [],
    parsedAt: '2026-11-27T18:35:00.000Z',
  },
  null,
  2
);

export const INVALID_PORTFOLIO_JSON = '{"holdings": "not-an-array", "corrupt": true';

export const RETIREE_SWP_SCENARIO: DiversificationSimInput = {
  startDate: '2025-04-01',
  swpStartDate: '2028-04-01',
  initialAmount: 10_000_000,
  simulationYears: 15,
  buckets: [
    {
      id: 'b-eq',
      label: 'Nifty 50 + Flexi Cap Equity',
      assetClass: 'equity',
      allocationPct: 45,
      expectedReturnPct: 12,
    },
    {
      id: 'b-hyb-eq',
      label: 'Aggressive Hybrid Equity',
      assetClass: 'hybrid_equity',
      allocationPct: 15,
      expectedReturnPct: 10.5,
    },
    {
      id: 'b-debt',
      label: 'Corporate Bond & Liquid Debt',
      assetClass: 'debt',
      allocationPct: 25,
      expectedReturnPct: 7.2,
      purchasedBeforeApr2023: false,
    },
    {
      id: 'b-gold',
      label: 'Sovereign / ETF Gold',
      assetClass: 'gold',
      allocationPct: 15,
      expectedReturnPct: 8.5,
    },
  ],
  enableSwp: true,
  initialMonthlySwp: 60_000,
  annualSwpIncreasePct: 6,
  swpSourceOrder: 'debt_first',
  annualRebalance: true,
  investorSlabRatePct: 30,
  includeCess: true,
  equityLtcgExemptionInr: 125_000,
};

export interface SalariedGoalScenario {
  sip: SipInput;
  goal: GoalPlanInput;
  elss: ElssInput;
}

export const SALARIED_GOAL_SCENARIO: SalariedGoalScenario = {
  sip: {
    monthlyAmount: 25_000,
    annualReturnPct: 12,
    years: 15,
    stepUpPct: 10,
    inflationPct: 6,
  },
  goal: {
    targetAmountToday: 5_000_000,
    years: 12,
    inflationPct: 6,
    expectedReturnPct: 12,
    existingSavings: 400_000,
    stepUpPct: 8,
  },
  elss: {
    annualInvestment: 150_000,
    taxSlabPct: 30,
    expectedReturnPct: 12,
    years: 10,
    includeCess: true,
  },
};
