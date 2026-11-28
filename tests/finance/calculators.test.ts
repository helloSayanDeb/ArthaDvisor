import { describe, expect, it } from 'vitest';
import {
  calculateCostOfDelay,
  calculateElssTaxSavings,
  calculateGoalPlan,
  calculateLumpsum,
  calculateSip,
  calculateStp,
  calculateSwp,
  calculateXirr,
} from '@/lib/finance/calculators';

describe('calculateSip', () => {
  it('matches closed-form annuity-due compounding for flat monthly SIP', () => {
    const monthlyAmount = 10_000;
    const annualReturnPct = 12;
    const years = 10;
    const res = calculateSip({ monthlyAmount, annualReturnPct, years });

    const r = Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1;
    const n = years * 12;
    const expectedMaturity = monthlyAmount * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);

    expect(res.totalInvested).toBeCloseTo(1_200_000, 6);
    expect(res.maturityValue).toBeCloseTo(expectedMaturity, 4);
    expect(res.estimatedReturns).toBeCloseTo(res.maturityValue - res.totalInvested, 6);
    expect(res.realMaturityValue).toBeCloseTo(res.maturityValue, 6);
    expect(res.wealthMultiplier).toBeCloseTo(res.maturityValue / res.totalInvested, 6);
    expect(res.schedule).toHaveLength(10);
  });

  it('returns exact principal at 0% return and discounts real value with inflationPct', () => {
    const zeroRet = calculateSip({
      monthlyAmount: 5_000,
      annualReturnPct: 0,
      years: 5,
      inflationPct: 6,
    });
    expect(zeroRet.totalInvested).toBe(300_000);
    expect(zeroRet.maturityValue).toBeCloseTo(300_000, 6);
    expect(zeroRet.estimatedReturns).toBeCloseTo(0, 6);
    expect(zeroRet.realMaturityValue).toBeCloseTo(300_000 / Math.pow(1.06, 5), 4);
  });

  it('supports percentage step-up, fixed INR step-up, and prioritizes stepUpPct when both are set', () => {
    const pctStep = calculateSip({
      monthlyAmount: 10_000,
      annualReturnPct: 10,
      years: 3,
      stepUpPct: 10,
    });
    expect(pctStep.totalInvested).toBeCloseTo(12 * (10_000 + 11_000 + 12_100), 4);

    const fixedStep = calculateSip({
      monthlyAmount: 10_000,
      annualReturnPct: 10,
      years: 3,
      stepUpFixedInr: 2_000,
    });
    expect(fixedStep.totalInvested).toBeCloseTo(12 * (10_000 + 12_000 + 14_000), 4);

    const bothSet = calculateSip({
      monthlyAmount: 10_000,
      annualReturnPct: 10,
      years: 3,
      stepUpPct: 10,
      stepUpFixedInr: 5_000,
    });
    expect(bothSet.totalInvested).toBeCloseTo(pctStep.totalInvested, 4);
  });

  it('handles zero monthlyAmount, clamps years to [1, 50], and floors -100% return at -0.99/mo', () => {
    const zeroSip = calculateSip({ monthlyAmount: 0, annualReturnPct: 12, years: 5 });
    expect(zeroSip.totalInvested).toBe(0);
    expect(zeroSip.maturityValue).toBe(0);
    expect(zeroSip.wealthMultiplier).toBe(0);

    const minYears = calculateSip({ monthlyAmount: 1_000, annualReturnPct: 10, years: 0 });
    const maxYears = calculateSip({ monthlyAmount: 1_000, annualReturnPct: 10, years: 99 });
    expect(minYears.schedule).toHaveLength(1);
    expect(maxYears.schedule).toHaveLength(50);

    const wipeout = calculateSip({ monthlyAmount: 1_000, annualReturnPct: -100, years: 1 });
    expect(wipeout.maturityValue).toBeGreaterThanOrEqual(0);
    expect(wipeout.maturityValue).toBeLessThan(100);
  });
});

describe('calculateLumpsum', () => {
  it('compounds principal annually and computes inflation-adjusted real value', () => {
    const res = calculateLumpsum({
      principal: 500_000,
      annualReturnPct: 12,
      years: 8,
      inflationPct: 5,
    });
    const expected = 500_000 * Math.pow(1.12, 8);
    expect(res.maturityValue).toBeCloseTo(expected, 4);
    expect(res.estimatedReturns).toBeCloseTo(expected - 500_000, 4);
    expect(res.realMaturityValue).toBeCloseTo(expected / Math.pow(1.05, 8), 4);
    expect(res.schedule).toHaveLength(8);
  });

  it('handles zero principal and clamps years to [1, 50]', () => {
    const zeroRes = calculateLumpsum({ principal: 0, annualReturnPct: 12, years: 5 });
    expect(zeroRes.maturityValue).toBe(0);
    expect(zeroRes.estimatedReturns).toBe(0);

    expect(calculateLumpsum({ principal: 100, annualReturnPct: 10, years: 0 }).schedule).toHaveLength(1);
    expect(calculateLumpsum({ principal: 100, annualReturnPct: 10, years: 80 }).schedule).toHaveLength(50);
  });
});

describe('calculateSwp', () => {
  it('preserves corpus under a sustainable withdrawal rate', () => {
    const res = calculateSwp({
      initialCorpus: 10_000_000,
      monthlyWithdrawal: 40_000,
      annualReturnPct: 8,
      years: 10,
    });
    expect(res.depletedYear).toBeNull();
    expect(res.depletedMonth).toBeNull();
    expect(res.totalWithdrawn).toBeCloseTo(40_000 * 120, 4);
    expect(res.finalBalance).toBeGreaterThan(10_000_000);
  });

  it('tracks depletion year/month and accelerates depletion with annualStepUpPct', () => {
    const flat = calculateSwp({
      initialCorpus: 600_000,
      monthlyWithdrawal: 18_000,
      annualReturnPct: 6,
      years: 5,
    });
    const stepped = calculateSwp({
      initialCorpus: 600_000,
      monthlyWithdrawal: 18_000,
      annualReturnPct: 6,
      years: 5,
      annualStepUpPct: 15,
    });

    expect(flat.depletedYear).not.toBeNull();
    expect(flat.depletedMonth).not.toBeNull();
    expect(flat.finalBalance).toBe(0);

    expect(stepped.depletedYear).not.toBeNull();
    const flatMonths = (flat.depletedYear! - 1) * 12 + flat.depletedMonth!;
    const steppedMonths = (stepped.depletedYear! - 1) * 12 + stepped.depletedMonth!;
    expect(steppedMonths).toBeLessThanOrEqual(flatMonths);
  });

  it('depletes immediately in Year 1 Month 1 when initialCorpus is 0', () => {
    const res = calculateSwp({
      initialCorpus: 0,
      monthlyWithdrawal: 10_000,
      annualReturnPct: 8,
      years: 3,
    });
    expect(res.depletedYear).toBe(1);
    expect(res.depletedMonth).toBe(1);
    expect(res.totalWithdrawn).toBe(0);
    expect(res.finalBalance).toBe(0);
  });

  it('detects exact depletion on Year 1 Month 12 when balance hits 0 before horizon ends', () => {
    const res = calculateSwp({
      initialCorpus: 12_000,
      monthlyWithdrawal: 1_000,
      annualReturnPct: 0,
      years: 2,
    });
    expect(res.depletedYear).toBe(1);
    expect(res.depletedMonth).toBe(12);
    expect(res.finalBalance).toBe(0);
  });
});

describe('calculateStp', () => {
  it('transfers fixed monthly amounts from source to target', () => {
    const res = calculateStp({
      sourceCorpus: 1_200_000,
      monthlyTransfer: 100_000,
      sourceReturnPct: 6,
      targetReturnPct: 12,
      years: 2,
    });
    expect(res.sourceRemaining).toBe(0);
    expect(res.totalTransferred).toBeGreaterThan(1_200_000);
    expect(res.targetValue).toBeGreaterThan(res.totalTransferred);
    expect(res.combinedValue).toBeCloseTo(res.sourceRemaining + res.targetValue, 6);
  });

  it('transfers only accrued profit in profitTransferOnly mode and zero during negative source return', () => {
    const positiveProfit = calculateStp({
      sourceCorpus: 1_000_000,
      monthlyTransfer: 50_000,
      sourceReturnPct: 7,
      targetReturnPct: 12,
      years: 3,
      profitTransferOnly: true,
    });
    expect(positiveProfit.sourceRemaining).toBeCloseTo(1_000_000, 4);
    expect(positiveProfit.totalTransferred).toBeGreaterThan(0);
    expect(positiveProfit.targetValue).toBeGreaterThan(positiveProfit.totalTransferred);

    const negativeProfit = calculateStp({
      sourceCorpus: 1_000_000,
      monthlyTransfer: 50_000,
      sourceReturnPct: -5,
      targetReturnPct: 12,
      years: 2,
      profitTransferOnly: true,
    });
    expect(negativeProfit.totalTransferred).toBe(0);
    expect(negativeProfit.targetValue).toBe(0);
    expect(negativeProfit.sourceRemaining).toBeLessThan(1_000_000);
  });
});

describe('calculateGoalPlan', () => {
  it('round-trips requiredMonthlySip and requiredStepUpInitialSip back to netTargetGap', () => {
    const res = calculateGoalPlan({
      targetAmountToday: 5_000_000,
      years: 12,
      inflationPct: 6,
      expectedReturnPct: 12,
      existingSavings: 500_000,
      stepUpPct: 10,
    });

    expect(res.netTargetGap).toBeGreaterThan(0);
    const flatCheck = calculateSip({
      monthlyAmount: res.requiredMonthlySip,
      annualReturnPct: 12,
      years: 12,
    });
    expect(flatCheck.maturityValue).toBeCloseTo(res.netTargetGap, 0);

    const stepUpCheck = calculateSip({
      monthlyAmount: res.requiredStepUpInitialSip,
      annualReturnPct: 12,
      years: 12,
      stepUpPct: 10,
    });
    expect(stepUpCheck.maturityValue).toBeCloseTo(res.netTargetGap, -1);
    expect(res.requiredStepUpInitialSip).toBeLessThan(res.requiredMonthlySip);
  });

  it('returns zero requirements when existingSavings covers the inflation-adjusted target', () => {
    const res = calculateGoalPlan({
      targetAmountToday: 1_000_000,
      years: 10,
      inflationPct: 5,
      expectedReturnPct: 12,
      existingSavings: 2_000_000,
    });
    expect(res.netTargetGap).toBe(0);
    expect(res.requiredMonthlySip).toBe(0);
    expect(res.requiredStepUpInitialSip).toBe(0);
    expect(res.requiredLumpsumToday).toBe(0);
  });

  it('uses linear division fallback at 0% return and sets step-up equal to flat SIP when stepUpPct is 0', () => {
    const res = calculateGoalPlan({
      targetAmountToday: 1_200_000,
      years: 5,
      inflationPct: 0,
      expectedReturnPct: 0,
      stepUpPct: 0,
    });
    expect(res.requiredMonthlySip).toBeCloseTo(1_200_000 / 60, 4);
    expect(res.requiredStepUpInitialSip).toBeCloseTo(res.requiredMonthlySip, 4);
  });
});

describe('calculateElssTaxSavings', () => {
  it('enforces the ₹1.5L Sec 80C cap and toggles 4% cess accurately', () => {
    const withCess = calculateElssTaxSavings({
      annualInvestment: 250_000,
      taxSlabPct: 30,
      expectedReturnPct: 12,
      years: 5,
      includeCess: true,
    });
    expect(withCess.eligible80C).toBe(150_000);
    expect(withCess.annualTaxSaved).toBeCloseTo(150_000 * 0.3 * 1.04, 4);
    expect(withCess.totalTaxSavedOverHorizon).toBeCloseTo(withCess.annualTaxSaved * 5, 4);
    expect(withCess.effectiveReturnBoostPct).toBeGreaterThan(0);

    const noCess = calculateElssTaxSavings({
      annualInvestment: 250_000,
      taxSlabPct: 30,
      expectedReturnPct: 12,
      years: 5,
      includeCess: false,
    });
    expect(noCess.annualTaxSaved).toBeCloseTo(45_000, 4);
  });

  it('clamps years to [3, 35] and handles zero investment', () => {
    const zeroInv = calculateElssTaxSavings({
      annualInvestment: 0,
      taxSlabPct: 30,
      expectedReturnPct: 12,
      years: 2,
    });
    expect(zeroInv.eligible80C).toBe(0);
    expect(zeroInv.annualTaxSaved).toBe(0);
    expect(zeroInv.effectiveReturnBoostPct).toBe(0);

    const clampedHigh = calculateElssTaxSavings({
      annualInvestment: 150_000,
      taxSlabPct: 30,
      expectedReturnPct: 12,
      years: 50,
    });
    expect(clampedHigh.totalTaxSavedOverHorizon).toBeCloseTo(clampedHigh.annualTaxSaved * 35, 4);
  });
});

describe('calculateCostOfDelay', () => {
  it('computes strictly increasing wealthLost across [0, 1, 3, 5] delays for 15Y horizon', () => {
    const rows = calculateCostOfDelay(10_000, 12, 15);
    expect(rows.map((r) => r.delayYears)).toEqual([0, 1, 3, 5]);
    expect(rows[0].wealthLost).toBe(0);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].wealthLost).toBeGreaterThan(rows[i - 1].wealthLost);
      expect(rows[i].invested).toBeLessThan(rows[i - 1].invested);
    }
  });

  it('filters out delays leaving fewer than 1 year in horizon', () => {
    const rows = calculateCostOfDelay(10_000, 12, 3);
    expect(rows.map((r) => r.delayYears)).toEqual([0, 1]);
  });
});

describe('calculateXirr', () => {
  it('solves 12% annualized lumpsum over 1461 days and monthly SIP cashflows', () => {
    const lumpsum = calculateXirr([
      { date: '2020-01-01', amount: -100_000 },
      { date: '2024-01-01', amount: 100_000 * Math.pow(1.12, 1461 / 365.25) },
    ]);
    expect(lumpsum.converged).toBe(true);
    expect(lumpsum.xirrPct).toBeCloseTo(12, 4);

    const negative = calculateXirr([
      { date: '2022-01-01', amount: -100_000 },
      { date: '2024-01-01', amount: 81_000 },
    ]);
    expect(negative.converged).toBe(true);
    expect(negative.xirrPct).not.toBeNull();
    expect(negative.xirrPct!).toBeLessThan(0);
  });

  it('returns non-converged null for degenerate inputs and ignores zero cashflows', () => {
    expect(calculateXirr([]).xirrPct).toBeNull();
    expect(calculateXirr([{ date: '2024-01-01', amount: -1000 }]).xirrPct).toBeNull();
    expect(
      calculateXirr([
        { date: '2024-01-01', amount: -1000 },
        { date: '2024-06-01', amount: -1000 },
      ]).xirrPct,
    ).toBeNull();
    expect(
      calculateXirr([
        { date: '2024-01-01', amount: 1000 },
        { date: '2024-06-01', amount: 1000 },
      ]).xirrPct,
    ).toBeNull();
    expect(
      calculateXirr([
        { date: '2024-01-01', amount: -1000 },
        { date: '2024-01-01', amount: 1200 },
      ]).xirrPct,
    ).toBeNull();

    const withZero = calculateXirr([
      { date: '2023-01-01', amount: -10_000 },
      { date: '2023-06-01', amount: 0 },
      { date: '2024-01-01', amount: 11_200 },
    ]);
    expect(withZero.converged).toBe(true);
    expect(withZero.totalInvested).toBe(10_000);
    expect(withZero.totalInflows).toBe(11_200);
  });
});
