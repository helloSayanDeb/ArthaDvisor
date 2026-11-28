import { describe, expect, it } from 'vitest';
import {
  auditDiversificationSimulation,
  auditPortfolioXRay,
} from '@/lib/verification/portfolioAuditor';
import type {
  CorrelationMatrixResult,
  DiversificationSimInput,
  DiversificationSimResult,
} from '~types/finance';
import type { OverlapPairResult } from '~types/holdings';
import type { PortfolioHoldingItem } from '~types/portfolio';

function makeBaseSimInput(
  overrides: Partial<DiversificationSimInput> = {},
): DiversificationSimInput {
  return {
    startDate: '2024-01-01',
    swpStartDate: '2024-01-01',
    initialAmount: 10_000_000,
    simulationYears: 10,
    buckets: [
      {
        id: 'eq',
        label: 'Equity',
        assetClass: 'equity',
        allocationPct: 60,
        expectedReturnPct: 12,
      },
      {
        id: 'debt',
        label: 'Debt',
        assetClass: 'debt',
        allocationPct: 40,
        expectedReturnPct: 7,
      },
    ],
    enableSwp: true,
    initialMonthlySwp: 45_000,
    annualSwpIncreasePct: 6,
    swpSourceOrder: 'debt_first',
    annualRebalance: false,
    investorSlabRatePct: 30,
    includeCess: true,
    equityLtcgExemptionInr: 125_000,
    ...overrides,
  };
}

function makeBaseSimResult(
  overrides: Partial<Omit<DiversificationSimResult, 'auditFindings'>> = {},
): Omit<DiversificationSimResult, 'auditFindings'> {
  return {
    yearlyRows: [],
    fyTaxRows: [
      {
        financialYear: 'FY 2024-25',
        totalWithdrawals: 540_000,
        totalCapitalGains: 100_000,
        ltcgGains: 100_000,
        stcgGains: 0,
        slabGains: 0,
        ltcgExemptionUsed: 100_000,
        ltcgTax: 0,
        stcgTax: 0,
        slabTax: 0,
        totalTax: 0,
      },
    ],
    swpDetailsByYear: {},
    finalPortfolioValue: 15_000_000,
    totalSwpWithdrawn: 5_000_000,
    totalTaxesPaid: 0,
    totalCapitalGains: 100_000,
    netAfterTaxWealth: 15_000_000,
    swpDepleted: false,
    ...overrides,
  };
}

function makeHolding(
  overrides: Partial<PortfolioHoldingItem> = {},
): PortfolioHoldingItem {
  return {
    id: 'h1',
    folioNumber: '123456/01',
    schemeCode: 122639,
    isin: 'INF879O01027',
    schemeName: 'Parag Parikh Flexi Cap Fund',
    amcName: 'PPFAS Mutual Fund',
    planType: 'Direct',
    category: 'Flexi Cap Equity',
    units: 1000,
    nav: 70,
    navDate: '2025-03-31',
    costValue: 50_000,
    marketValue: 70_000,
    xirrPct: null,
    transactions: [],
    ...overrides,
  };
}

describe('auditDiversificationSimulation', () => {
  it('flags CORPUS_DEPLETION (critical) when swpDepleted is true', () => {
    const findings = auditDiversificationSimulation(
      makeBaseSimInput({ initialMonthlySwp: 120_000 }),
      makeBaseSimResult({ swpDepleted: true, finalPortfolioValue: 0 }),
    );
    const depletion = findings.find((f) => f.code === 'CORPUS_DEPLETION');
    expect(depletion).toBeDefined();
    expect(depletion?.severity).toBe('critical');
    expect(findings.some((f) => f.code === 'SUSTAINABLE_SWP')).toBe(false);
  });

  it('flags HIGH_WITHDRAWAL_RATE (>7%/yr) vs SUSTAINABLE_SWP (<=7%/yr)', () => {
    const highRate = auditDiversificationSimulation(
      makeBaseSimInput({ initialAmount: 10_000_000, initialMonthlySwp: 60_000 }), // 7.2%/yr
      makeBaseSimResult(),
    );
    expect(highRate.find((f) => f.code === 'HIGH_WITHDRAWAL_RATE')?.severity).toBe('warning');

    const safeRate = auditDiversificationSimulation(
      makeBaseSimInput({ initialAmount: 10_000_000, initialMonthlySwp: 58_333 }), // ~7.0%/yr
      makeBaseSimResult(),
    );
    expect(safeRate.find((f) => f.code === 'SUSTAINABLE_SWP')?.severity).toBe('pass');
  });

  it('flags DEBT_SLAB_TAX_DRAG only when debt/hybrid_debt > 0, slab >= 20, enableSwp, and slabTax > 0', () => {
    const triggered = auditDiversificationSimulation(
      makeBaseSimInput({ investorSlabRatePct: 20 }),
      makeBaseSimResult({
        fyTaxRows: [
          {
            financialYear: 'FY 2024-25',
            totalWithdrawals: 500_000,
            totalCapitalGains: 50_000,
            ltcgGains: 0,
            stcgGains: 0,
            slabGains: 50_000,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 0,
            slabTax: 10_400,
            totalTax: 10_400,
          },
        ],
      }),
    );
    expect(triggered.find((f) => f.code === 'DEBT_SLAB_TAX_DRAG')?.severity).toBe('warning');

    const lowSlab = auditDiversificationSimulation(
      makeBaseSimInput({ investorSlabRatePct: 10 }),
      makeBaseSimResult({
        fyTaxRows: [
          {
            financialYear: 'FY 2024-25',
            totalWithdrawals: 500_000,
            totalCapitalGains: 50_000,
            ltcgGains: 0,
            stcgGains: 0,
            slabGains: 50_000,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 0,
            slabTax: 5_200,
            totalTax: 5_200,
          },
        ],
      }),
    );
    expect(lowSlab.some((f) => f.code === 'DEBT_SLAB_TAX_DRAG')).toBe(false);
  });

  it('flags ADVANCE_TAX_THRESHOLD strictly above ₹10,000 and UNUSED_LTCG_HARVEST above ₹2L when rebalance is off', () => {
    const boundary = auditDiversificationSimulation(
      makeBaseSimInput({ annualRebalance: false }),
      makeBaseSimResult({
        fyTaxRows: [
          {
            financialYear: 'FY 2024-25',
            totalWithdrawals: 100_000,
            totalCapitalGains: 50_000,
            ltcgGains: 0,
            stcgGains: 50_000,
            slabGains: 0,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 10_000,
            slabTax: 0,
            totalTax: 10_000,
          },
        ],
      }),
    );
    expect(boundary.some((f) => f.code === 'ADVANCE_TAX_THRESHOLD')).toBe(false);
    expect(boundary.some((f) => f.code === 'UNUSED_LTCG_HARVEST')).toBe(false);

    const triggered = auditDiversificationSimulation(
      makeBaseSimInput({ annualRebalance: false, equityLtcgExemptionInr: 125_000 }),
      makeBaseSimResult({
        fyTaxRows: [
          {
            financialYear: 'FY 2024-25',
            totalWithdrawals: 200_000,
            totalCapitalGains: 60_000,
            ltcgGains: 0,
            stcgGains: 60_000,
            slabGains: 0,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 10_001,
            slabTax: 0,
            totalTax: 10_001,
          },
          {
            financialYear: 'FY 2025-26',
            totalWithdrawals: 200_000,
            totalCapitalGains: 0,
            ltcgGains: 0,
            stcgGains: 0,
            slabGains: 0,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 0,
            slabTax: 0,
            totalTax: 0,
          },
        ],
      }),
    );
    expect(triggered.find((f) => f.code === 'ADVANCE_TAX_THRESHOLD')?.severity).toBe('opportunity');
    expect(triggered.find((f) => f.code === 'UNUSED_LTCG_HARVEST')?.severity).toBe('opportunity');

    const suppressedRebalance = auditDiversificationSimulation(
      makeBaseSimInput({ annualRebalance: true }),
      makeBaseSimResult({
        fyTaxRows: [
          {
            financialYear: 'FY 2024-25',
            totalWithdrawals: 0,
            totalCapitalGains: 0,
            ltcgGains: 0,
            stcgGains: 0,
            slabGains: 0,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 0,
            slabTax: 0,
            totalTax: 0,
          },
          {
            financialYear: 'FY 2025-26',
            totalWithdrawals: 0,
            totalCapitalGains: 0,
            ltcgGains: 0,
            stcgGains: 0,
            slabGains: 0,
            ltcgExemptionUsed: 0,
            ltcgTax: 0,
            stcgTax: 0,
            slabTax: 0,
            totalTax: 0,
          },
        ],
      }),
    );
    expect(suppressedRebalance.some((f) => f.code === 'UNUSED_LTCG_HARVEST')).toBe(false);
  });
});

describe('auditPortfolioXRay', () => {
  it('returns empty array for empty holdings', () => {
    expect(auditPortfolioXRay([], [])).toEqual([]);
  });

  it('detects Regular plan commission drag vs 100% Direct plan hygiene', () => {
    const regularFindings = auditPortfolioXRay(
      [makeHolding({ planType: 'Regular', marketValue: 1_000_000, costValue: 900_000 })],
      [],
    );
    const drag = regularFindings.find((f) => f.code === 'REGULAR_PLAN_COMMISSION_DRAG');
    expect(drag).toBeDefined();
    expect(drag?.severity).toBe('critical');
    expect(drag?.detail).toContain('8,500');

    const directFindings = auditPortfolioXRay([makeHolding()], []);
    expect(directFindings.find((f) => f.code === 'DIRECT_PLAN_HYGIENE')?.severity).toBe('pass');
  });

  it('flags PORTFOLIO_CLUTTER strictly above 6 equity schemes', () => {
    const sixHoldings = Array.from({ length: 6 }, (_, i) =>
      makeHolding({ id: `h${i}`, schemeCode: 100 + i, costValue: 50_000, marketValue: 55_000 }),
    );
    expect(auditPortfolioXRay(sixHoldings, []).some((f) => f.code === 'PORTFOLIO_CLUTTER')).toBe(
      false,
    );

    const sevenHoldings = [
      ...sixHoldings,
      makeHolding({ id: 'h6', schemeCode: 106, category: 'Mid Cap', costValue: 50_000, marketValue: 55_000 }),
    ];
    expect(
      auditPortfolioXRay(sevenHoldings, []).find((f) => f.code === 'PORTFOLIO_CLUTTER')?.severity,
    ).toBe('warning');
  });

  it('flags HIGH_STOCK_OVERLAP at >= 35% selecting the worst pair', () => {
    const pairsBelow: OverlapPairResult[] = [
      {
        schemeCodeA: 1,
        schemeNameA: 'Fund A',
        schemeCodeB: 2,
        schemeNameB: 'Fund B',
        overlapPct: 34.9,
        commonStockCount: 12,
        disclosureDateA: '2025-02-28',
        disclosureDateB: '2025-02-28',
        commonStocks: [],
      },
    ];
    expect(
      auditPortfolioXRay([makeHolding()], pairsBelow).some((f) => f.code === 'HIGH_STOCK_OVERLAP'),
    ).toBe(false);

    const pairsAbove: OverlapPairResult[] = [
      ...pairsBelow,
      {
        schemeCodeA: 1,
        schemeNameA: 'Fund A',
        schemeCodeB: 3,
        schemeNameB: 'Fund C',
        overlapPct: 52.4,
        commonStockCount: 25,
        disclosureDateA: '2025-02-28',
        disclosureDateB: '2025-02-28',
        commonStocks: [],
      },
    ];
    const overlapFinding = auditPortfolioXRay([makeHolding()], pairsAbove).find(
      (f) => f.code === 'HIGH_STOCK_OVERLAP',
    );
    expect(overlapFinding?.severity).toBe('warning');
    expect(overlapFinding?.metricLabel).toBe('52.4% overlap');
  });

  it('flags HIGH_NAV_CORRELATION strictly above 0.88 off-diagonal', () => {
    const corrBoundary: CorrelationMatrixResult = {
      schemeCodes: [1, 2],
      schemeNames: ['Fund A', 'Fund B'],
      matrix: [
        [1, 0.88],
        [0.88, 1],
      ],
      overlappingDays: 200,
    };
    expect(
      auditPortfolioXRay([makeHolding()], [], corrBoundary).some(
        (f) => f.code === 'HIGH_NAV_CORRELATION',
      ),
    ).toBe(false);

    const corrHigh: CorrelationMatrixResult = {
      schemeCodes: [1, 2],
      schemeNames: ['Fund A', 'Fund B'],
      matrix: [
        [1, 0.94],
        [0.94, 1],
      ],
      overlappingDays: 200,
    };
    const corrFinding = auditPortfolioXRay([makeHolding()], [], corrHigh).find(
      (f) => f.code === 'HIGH_NAV_CORRELATION',
    );
    expect(corrFinding?.severity).toBe('warning');
    expect(corrFinding?.metricLabel).toBe('r = 0.94');
  });

  it('flags LTCG_HARVEST_HEADROOM when unrealized gain (clamped per holding) is in (0, 125000]', () => {
    const withinLimit = auditPortfolioXRay(
      [
        makeHolding({ id: 'g', costValue: 100_000, marketValue: 225_000 }),
        makeHolding({ id: 'loss', costValue: 100_000, marketValue: 80_000 }),
      ],
      [],
    );
    expect(withinLimit.find((f) => f.code === 'LTCG_HARVEST_HEADROOM')?.severity).toBe('opportunity');

    const aboveLimit = auditPortfolioXRay(
      [makeHolding({ id: 'g', costValue: 100_000, marketValue: 225_001 })],
      [],
    );
    expect(aboveLimit.some((f) => f.code === 'LTCG_HARVEST_HEADROOM')).toBe(false);
  });
});
