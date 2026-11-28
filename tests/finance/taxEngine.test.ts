import { describe, expect, it } from 'vitest';
import { simulateDiversifiedSwpPortfolio } from '@/lib/finance/taxEngine';
import type { DiversificationSimInput } from '~types/finance';

function makeSimInput(
  overrides: Partial<DiversificationSimInput> = {},
): DiversificationSimInput {
  return {
    startDate: '2022-01-01',
    swpStartDate: '2025-01-01',
    initialAmount: 1_000_000,
    simulationYears: 4,
    buckets: [
      {
        id: 'eq',
        label: 'Equity',
        assetClass: 'equity',
        allocationPct: 100,
        expectedReturnPct: 12,
      },
    ],
    enableSwp: true,
    initialMonthlySwp: 50_000,
    annualSwpIncreasePct: 0,
    swpSourceOrder: 'debt_first',
    annualRebalance: false,
    investorSlabRatePct: 30,
    includeCess: true,
    equityLtcgExemptionInr: 125_000,
    ...overrides,
  };
}

describe('simulateDiversifiedSwpPortfolio — FY 2024-26 Indian Tax Rules', () => {
  it('Fix 1a: Gold LTCG (>24m) pays flat 12.5% + 4% cess with ZERO Sec 112A exemption', () => {
    const res = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2022-01-01',
        swpStartDate: '2025-01-01',
        simulationYears: 4,
        buckets: [
          {
            id: 'gold',
            label: 'Gold ETF',
            assetClass: 'gold',
            allocationPct: 100,
            expectedReturnPct: 14,
          },
        ],
        initialMonthlySwp: 40_000,
      }),
    );

    const activeFy = res.fyTaxRows.find((r) => r.totalWithdrawals > 0);
    expect(activeFy).toBeDefined();
    expect(activeFy!.ltcgGains).toBeGreaterThan(0);
    expect(activeFy!.ltcgExemptionUsed).toBe(0);
    expect(activeFy!.slabTax).toBe(0);
    expect(activeFy!.ltcgTax).toBeCloseTo(activeFy!.ltcgGains * 0.125 * 1.04, 4);

    const year4Draws = res.swpDetailsByYear[4];
    expect(year4Draws.length).toBeGreaterThan(0);
    expect(year4Draws.every((d) => d.taxCategory === 'LTCG (12.5%)')).toBe(true);
  });

  it('Fix 1b: Gold LTCG does NOT consume Equity Sec 112A ₹1.25L exemption in SWP or annualRebalance', () => {
    const swpCombo = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2021-04-01',
        swpStartDate: '2024-05-01',
        initialAmount: 1_000_000,
        simulationYears: 4,
        buckets: [
          {
            id: 'gold',
            label: 'Gold',
            assetClass: 'gold',
            allocationPct: 50,
            expectedReturnPct: 15,
          },
          {
            id: 'eq',
            label: 'Equity',
            assetClass: 'equity',
            allocationPct: 50,
            expectedReturnPct: 12,
          },
        ],
        initialMonthlySwp: 100_000,
        swpSourceOrder: 'debt_first',
      }),
    );

    const fy2425 = swpCombo.fyTaxRows.find((r) => r.financialYear === 'FY 2024-25');
    expect(fy2425).toBeDefined();
    // Gold draws happened alongside Equity draws in FY 2024-25
    const eqDrawsFy = swpCombo.swpDetailsByYear[4]
      .filter((r) => r.financialYear === 'FY 2024-25' && r.bucketLabel === 'Equity')
      .reduce((s, r) => s + r.capitalGains, 0);
    const goldDrawsFy = swpCombo.swpDetailsByYear[4]
      .filter((r) => r.financialYear === 'FY 2024-25' && r.bucketLabel === 'Gold')
      .reduce((s, r) => s + r.capitalGains, 0);

    expect(goldDrawsFy).toBeGreaterThan(0);
    expect(eqDrawsFy).toBeGreaterThan(0);
    expect(fy2425!.ltcgExemptionUsed).toBeCloseTo(Math.min(125_000, eqDrawsFy), 2);

    const taxableLtcgExpected = goldDrawsFy + Math.max(0, eqDrawsFy - 125_000);
    expect(fy2425!.ltcgTax).toBeCloseTo(taxableLtcgExpected * 0.125 * 1.04, 2);

    // Also verify annualRebalance trim of overweight gold leaves Equity exemption untouched
    const rebalCombo = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2021-04-01',
        swpStartDate: '2024-05-01',
        initialAmount: 2_000_000,
        simulationYears: 4,
        buckets: [
          {
            id: 'gold',
            label: 'Gold',
            assetClass: 'gold',
            allocationPct: 50,
            expectedReturnPct: 20,
          },
          {
            id: 'eq',
            label: 'Equity',
            assetClass: 'equity',
            allocationPct: 50,
            expectedReturnPct: 10,
          },
        ],
        enableSwp: false,
        annualRebalance: true,
      }),
    );
    const fyRebal = rebalCombo.fyTaxRows.find((r) => r.ltcgGains > 0);
    expect(fyRebal).toBeDefined();
    expect(fyRebal!.ltcgExemptionUsed).toBe(0);
    expect(fyRebal!.ltcgTax).toBeCloseTo(fyRebal!.ltcgGains * 0.125 * 1.04, 4);
  });

  it('Fix 1c: Gold redeemed within <=24 months is taxed at investor slab rate', () => {
    const res = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2024-01-01',
        swpStartDate: '2025-01-01',
        simulationYears: 2,
        buckets: [
          {
            id: 'gold',
            label: 'Gold',
            assetClass: 'gold',
            allocationPct: 100,
            expectedReturnPct: 12,
          },
        ],
        initialMonthlySwp: 20_000,
      }),
    );

    const year1Row = res.swpDetailsByYear[1].find((r) => r.date === '2025-01-01');
    expect(year1Row).toBeDefined();
    expect(year1Row!.holdingMonths).toBe(12);
    expect(year1Row!.taxCategory).toBe('SLAB RATE');
    expect(year1Row!.taxAmount).toBeCloseTo(year1Row!.capitalGains * 0.3 * 1.04, 4);
  });

  it('Fix 2a: hybrid_debt qualifies for 12.5% Sec 112 LTCG on/after 2025-04-01 when held >24m (0 exemption)', () => {
    // Purchased 2023-04-01: on 2025-04-01 (exactly 24m) -> SLAB RATE; on 2025-05-01 (25m) -> LTCG (12.5%)
    const resApr2023 = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2023-04-01',
        swpStartDate: '2025-04-01',
        simulationYears: 3,
        buckets: [
          {
            id: 'hd',
            label: 'Balanced Hybrid',
            assetClass: 'hybrid_debt',
            allocationPct: 100,
            expectedReturnPct: 10,
          },
        ],
        initialMonthlySwp: 15_000,
      }),
    );

    const m24 = resApr2023.swpDetailsByYear[2].find((r) => r.date === '2025-04-01');
    const m25 = resApr2023.swpDetailsByYear[3].find((r) => r.date === '2025-05-01');
    expect(m24?.taxCategory).toBe('SLAB RATE');
    expect(m25?.taxCategory).toBe('LTCG (12.5%)');
    expect(m25?.taxAmount).toBeCloseTo(m25!.capitalGains * 0.125 * 1.04, 4);
    expect(resApr2023.fyTaxRows.every((r) => r.ltcgExemptionUsed === 0)).toBe(true);

    // Explicit purchasedBeforeApr2023: false on 2023-02-01 -> 2025-03-01 (25m, < 2025-04-01) is SLAB; 2025-04-01 is LTCG
    const resPreAprFlagFalse = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2023-02-01',
        swpStartDate: '2025-03-01',
        simulationYears: 3,
        buckets: [
          {
            id: 'hd',
            label: 'Balanced Hybrid',
            assetClass: 'hybrid_debt',
            allocationPct: 100,
            expectedReturnPct: 10,
            purchasedBeforeApr2023: false,
          },
        ],
        initialMonthlySwp: 15_000,
      }),
    );

    const mar2025 = resPreAprFlagFalse.swpDetailsByYear[3].find((r) => r.date === '2025-03-01');
    const apr2025 = resPreAprFlagFalse.swpDetailsByYear[3].find((r) => r.date === '2025-04-01');
    expect(mar2025?.taxCategory).toBe('SLAB RATE');
    expect(apr2025?.taxCategory).toBe('LTCG (12.5%)');
  });

  it('Fix 2b: grandfathered pre-Apr 2023 debt gets 12.5% LTCG >= 2024-07-23 (>24m), while post-Apr 2023 & rebalanced debt lots pay slab rate', () => {
    const grandfathered = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2022-01-01',
        swpStartDate: '2024-06-01',
        simulationYears: 3,
        buckets: [
          {
            id: 'debt',
            label: 'Corporate Bond',
            assetClass: 'debt',
            allocationPct: 100,
            expectedReturnPct: 8,
            purchasedBeforeApr2023: true,
          },
        ],
        initialMonthlySwp: 20_000,
      }),
    );

    const jun2024 = grandfathered.swpDetailsByYear[3].find((r) => r.date === '2024-06-01');
    const aug2024 = grandfathered.swpDetailsByYear[3].find((r) => r.date === '2024-08-01');
    expect(jun2024?.taxCategory).toBe('SLAB RATE');
    expect(aug2024?.taxCategory).toBe('LTCG (12.5%)');
    expect(grandfathered.fyTaxRows.every((r) => r.ltcgExemptionUsed === 0)).toBe(true);

    const postAprDebt = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2023-05-01',
        swpStartDate: '2025-06-01',
        simulationYears: 4,
        buckets: [
          {
            id: 'debt',
            label: 'Post-2023 Debt',
            assetClass: 'debt',
            allocationPct: 100,
            expectedReturnPct: 8,
          },
        ],
        initialMonthlySwp: 20_000,
      }),
    );
    expect(postAprDebt.fyTaxRows.every((r) => r.ltcgGains === 0)).toBe(true);
    expect(postAprDebt.fyTaxRows.some((r) => r.slabTax > 0)).toBe(true);

    // Rebalance lot check: initial pre-2023 debt lot vs post-2023 rebalanced debt lot
    const rebalMixedLots = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2022-01-01',
        swpStartDate: '2026-02-01',
        initialAmount: 1_000_000,
        simulationYears: 5,
        buckets: [
          {
            id: 'eq',
            label: 'Equity',
            assetClass: 'equity',
            allocationPct: 50,
            expectedReturnPct: 30,
          },
          {
            id: 'debt',
            label: 'Debt',
            assetClass: 'debt',
            allocationPct: 50,
            expectedReturnPct: 5,
            purchasedBeforeApr2023: true,
          },
        ],
        initialMonthlySwp: 200_000,
        swpSourceOrder: 'debt_first',
        annualRebalance: true,
      }),
    );
    // Debt bucket was topped up on 2024-01-01 (>= 2023-04-01); draining all debt in 2026 hits both initial LTCG lot & rebalanced slab lot
    const totalDebtSlabGains = rebalMixedLots.fyTaxRows.reduce((s, r) => s + r.slabGains, 0);
    const totalLtcgGains = rebalMixedLots.fyTaxRows.reduce((s, r) => s + r.ltcgGains, 0);
    expect(totalLtcgGains).toBeGreaterThan(0);
    expect(totalDebtSlabGains).toBeGreaterThan(0);
  });

  it('Fix 3a: enforces exact calendar-month IT Act Sec 2(42A) >12m / >24m across leap years and month-ends', () => {
    // Leap-year equity: 2024-01-01 -> 2025-01-01 (366 days, exactly 12m) MUST be STCG; 2025-02-01 -> LTCG
    const leapEq = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2024-01-01',
        swpStartDate: '2025-01-01',
        simulationYears: 2,
        initialMonthlySwp: 25_000,
      }),
    );
    const leapM12 = leapEq.swpDetailsByYear[1].find((r) => r.date === '2025-01-01');
    const leapM13 = leapEq.swpDetailsByYear[2].find((r) => r.date === '2025-02-01');
    expect(leapM12?.holdingMonths).toBe(12);
    expect(leapM12?.taxCategory).toBe('STCG (20%)');
    expect(leapM13?.holdingMonths).toBe(13);
    expect(leapM13?.taxCategory).toBe('EXEMPT');

    // Non-leap equity: 2025-01-01 -> 2026-01-01 (365 days, 12m) -> STCG; 2026-02-01 -> LTCG
    const nonLeapEq = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2025-01-01',
        swpStartDate: '2026-01-01',
        simulationYears: 2,
        initialMonthlySwp: 25_000,
      }),
    );
    expect(nonLeapEq.swpDetailsByYear[1].find((r) => r.date === '2026-01-01')?.taxCategory).toBe('STCG (20%)');
    expect(nonLeapEq.swpDetailsByYear[2].find((r) => r.date === '2026-02-01')?.taxCategory).toBe('EXEMPT');

    // Month-end Jan 31 clamping: 2024-01-31 -> 2025-01-31 (12m -> STCG) -> 2025-02-28 (13m -> EXEMPT)
    const jan31Eq = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2024-01-31',
        swpStartDate: '2025-01-31',
        simulationYears: 2,
        initialMonthlySwp: 25_000,
      }),
    );
    expect(jan31Eq.swpDetailsByYear[1].find((r) => r.date === '2025-01-31')?.taxCategory).toBe('STCG (20%)');
    expect(jan31Eq.swpDetailsByYear[2].find((r) => r.date === '2025-02-28')?.taxCategory).toBe('EXEMPT');

    // Leap Feb 29 Gold 24m: 2024-02-29 -> 2026-02-28 (24m -> SLAB) -> 2026-03-29 (25m -> LTCG 12.5%)
    const feb29Gold = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2024-02-29',
        swpStartDate: '2026-02-28',
        simulationYears: 3,
        buckets: [
          {
            id: 'gold',
            label: 'Gold',
            assetClass: 'gold',
            allocationPct: 100,
            expectedReturnPct: 12,
          },
        ],
        initialMonthlySwp: 25_000,
      }),
    );
    expect(feb29Gold.swpDetailsByYear[2].find((r) => r.date === '2026-02-28')?.taxCategory).toBe('SLAB RATE');
    expect(feb29Gold.swpDetailsByYear[3].find((r) => r.date === '2026-03-29')?.taxCategory).toBe('LTCG (12.5%)');
  });

  it('Fix 3b: rebalance_equity_to_debt produces distinct draws and ending balances vs debt_first and proportional', () => {
    const shared = {
      startDate: '2022-01-01',
      swpStartDate: '2022-02-01',
      initialAmount: 10_000_000,
      simulationYears: 5,
      buckets: [
        {
          id: 'eq',
          label: 'Equity',
          assetClass: 'equity' as const,
          allocationPct: 60,
          expectedReturnPct: 15,
        },
        {
          id: 'debt',
          label: 'Debt',
          assetClass: 'debt' as const,
          allocationPct: 40,
          expectedReturnPct: 6,
        },
      ],
      enableSwp: true,
      initialMonthlySwp: 50_000,
      annualSwpIncreasePct: 0,
      annualRebalance: false,
      investorSlabRatePct: 30,
      includeCess: true,
      equityLtcgExemptionInr: 125_000,
    };

    const debtFirst = simulateDiversifiedSwpPortfolio({ ...shared, swpSourceOrder: 'debt_first' });
    const proportional = simulateDiversifiedSwpPortfolio({ ...shared, swpSourceOrder: 'proportional' });
    const rebalEqToDebt = simulateDiversifiedSwpPortfolio({
      ...shared,
      swpSourceOrder: 'rebalance_equity_to_debt',
    });

    const dfYear1Labels = new Set(debtFirst.swpDetailsByYear[1].map((r) => r.bucketLabel));
    const rebYear1Labels = new Set(rebalEqToDebt.swpDetailsByYear[1].map((r) => r.bucketLabel));
    expect(dfYear1Labels.has('Equity')).toBe(false);
    expect(rebYear1Labels.has('Equity')).toBe(true);

    // Compare Year 1 closing debt/equity balances across all three modes
    expect(rebalEqToDebt.yearlyRows[0].equityTotal).toBeLessThan(debtFirst.yearlyRows[0].equityTotal);
    expect(rebalEqToDebt.yearlyRows[0].debtTotal).toBeGreaterThan(proportional.yearlyRows[0].debtTotal);
    expect(rebalEqToDebt.yearlyRows[0].debtTotal).toBeGreaterThan(debtFirst.yearlyRows[0].debtTotal);
  });

  it('normalizes allocations, toggles cess, and marks swpDepleted on excessive withdrawals', () => {
    const depleted = simulateDiversifiedSwpPortfolio(
      makeSimInput({
        startDate: '2023-01-01',
        swpStartDate: '2023-02-01',
        initialAmount: 300_000,
        simulationYears: 3,
        buckets: [
          {
            id: 'eq',
            label: 'Equity',
            assetClass: 'equity',
            allocationPct: 30,
            expectedReturnPct: 10,
          },
          {
            id: 'debt',
            label: 'Debt',
            assetClass: 'debt',
            allocationPct: 20,
            expectedReturnPct: 6,
          },
        ],
        initialMonthlySwp: 50_000,
        includeCess: false,
      }),
    );

    expect(depleted.swpDepleted).toBe(true);
    expect(depleted.finalPortfolioValue).toBeCloseTo(0, 2);
    expect(depleted.auditFindings.some((f) => f.code === 'CORPUS_DEPLETION')).toBe(true);
  });

  it('settles FY tax from portfolio annually in from_portfolio mode and returns surviving endingLots', () => {
    const base = makeSimInput({
      startDate: '2023-05-01',
      swpStartDate: '2023-06-01',
      initialAmount: 5_000_000,
      simulationYears: 5,
      buckets: [
        {
          id: 'debt',
          label: 'Debt',
          assetClass: 'debt',
          allocationPct: 100,
          expectedReturnPct: 8,
        },
      ],
      initialMonthlySwp: 45_000,
      investorSlabRatePct: 30,
    });
    const external = simulateDiversifiedSwpPortfolio({ ...base, taxPaymentMode: 'external_cash' });
    const fromPort = simulateDiversifiedSwpPortfolio({ ...base, taxPaymentMode: 'from_portfolio' });

    expect(fromPort.totalTaxesPaid).toBeGreaterThan(0);
    // Settling taxes from portfolio each year reduces remaining compounding corpus vs external_cash
    expect(fromPort.finalPortfolioValue).toBeLessThan(external.finalPortfolioValue);
    expect(fromPort.netAfterTaxWealth).toBeCloseTo(fromPort.finalPortfolioValue, 4);
    expect(fromPort.endingLots).toBeDefined();
    expect(fromPort.endingLots!.length).toBeGreaterThan(0);
    expect(fromPort.endingLots![0].taxStatus).toBe('SLAB RATE');
  });
});
