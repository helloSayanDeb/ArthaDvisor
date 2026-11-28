import type {
  ElssInput,
  ElssResult,
  GoalPlanInput,
  GoalPlanResult,
  LumpsumInput,
  LumpsumResult,
  SipInput,
  SipResult,
  StpInput,
  StpResult,
  SwpInput,
  SwpResult,
  XirrCashflow,
  XirrResult,
  YearlyGrowthPoint,
} from '~types/finance';

function monthlyEffectiveRate(annualReturnPct: number): number {
  const annual = annualReturnPct / 100;
  if (annual <= -1) return -0.99;
  return Math.pow(1 + annual, 1 / 12) - 1;
}

export function calculateSip(input: SipInput): SipResult {
  const years = Math.max(1, Math.min(50, Math.round(input.years)));
  const monthlyRate = monthlyEffectiveRate(input.annualReturnPct);
  const stepUpPct = Math.max(0, input.stepUpPct ?? 0) / 100;
  const stepUpFixed = Math.max(0, input.stepUpFixedInr ?? 0);
  const inflationRate = Math.max(0, input.inflationPct ?? 0) / 100;

  let currentMonthlySip = Math.max(0, input.monthlyAmount);
  let totalInvested = 0;
  let balance = 0;
  const schedule: YearlyGrowthPoint[] = [];

  for (let year = 1; year <= years; year++) {
    for (let month = 1; month <= 12; month++) {
      balance = (balance + currentMonthlySip) * (1 + monthlyRate);
      totalInvested += currentMonthlySip;
    }

    const realValue = inflationRate > 0 ? balance / Math.pow(1 + inflationRate, year) : balance;
    schedule.push({
      year,
      invested: totalInvested,
      value: balance,
      gains: balance - totalInvested,
      realValue,
    });

    if (stepUpPct > 0) {
      currentMonthlySip = currentMonthlySip * (1 + stepUpPct);
    } else if (stepUpFixed > 0) {
      currentMonthlySip = currentMonthlySip + stepUpFixed;
    }
  }

  const finalReal = schedule[schedule.length - 1]?.realValue ?? balance;

  return {
    totalInvested,
    estimatedReturns: balance - totalInvested,
    maturityValue: balance,
    realMaturityValue: finalReal,
    wealthMultiplier: totalInvested > 0 ? balance / totalInvested : 0,
    schedule,
  };
}

export function calculateLumpsum(input: LumpsumInput): LumpsumResult {
  const years = Math.max(1, Math.min(50, Math.round(input.years)));
  const principal = Math.max(0, input.principal);
  const annual = input.annualReturnPct / 100;
  const inflation = Math.max(0, input.inflationPct ?? 0) / 100;

  const schedule: YearlyGrowthPoint[] = [];
  for (let year = 1; year <= years; year++) {
    const value = principal * Math.pow(1 + annual, year);
    const realValue = inflation > 0 ? value / Math.pow(1 + inflation, year) : value;
    schedule.push({
      year,
      invested: principal,
      value,
      gains: value - principal,
      realValue,
    });
  }

  const finalPoint = schedule[schedule.length - 1];
  const maturityValue = finalPoint?.value ?? principal;

  return {
    principal,
    estimatedReturns: maturityValue - principal,
    maturityValue,
    realMaturityValue: finalPoint?.realValue ?? maturityValue,
    schedule,
  };
}

export function calculateSwp(input: SwpInput): SwpResult {
  const years = Math.max(1, Math.min(50, Math.round(input.years)));
  const monthlyRate = monthlyEffectiveRate(input.annualReturnPct);
  const stepUpPct = Math.max(0, input.annualStepUpPct ?? 0) / 100;

  let balance = Math.max(0, input.initialCorpus);
  let monthlyDraw = Math.max(0, input.monthlyWithdrawal);
  let totalWithdrawn = 0;
  let depletedYear: number | null = null;
  let depletedMonth: number | null = null;
  const schedule: YearlyGrowthPoint[] = [];

  for (let year = 1; year <= years; year++) {
    let yearWithdrawn = 0;
    for (let month = 1; month <= 12; month++) {
      balance = balance * (1 + monthlyRate);
      const actualWithdrawal = Math.min(balance, monthlyDraw);
      balance -= actualWithdrawal;
      totalWithdrawn += actualWithdrawal;
      yearWithdrawn += actualWithdrawal;

      if (
        balance <= 0.01 &&
        (actualWithdrawal < monthlyDraw - 0.01 || year < years || month < 12) &&
        depletedYear === null
      ) {
        depletedYear = year;
        depletedMonth = month;
      }
    }

    schedule.push({
      year,
      invested: input.initialCorpus,
      value: Math.max(0, balance),
      gains: Math.max(0, balance) + totalWithdrawn - input.initialCorpus,
      withdrawn: yearWithdrawn,
    });

    if (stepUpPct > 0) {
      monthlyDraw *= 1 + stepUpPct;
    }
  }

  return {
    initialCorpus: input.initialCorpus,
    totalWithdrawn,
    finalBalance: Math.max(0, balance),
    depletedYear,
    depletedMonth,
    schedule,
  };
}

export function calculateStp(input: StpInput): StpResult {
  const years = Math.max(1, Math.min(30, Math.round(input.years)));
  const sourceMonthlyRate = monthlyEffectiveRate(input.sourceReturnPct);
  const targetMonthlyRate = monthlyEffectiveRate(input.targetReturnPct);
  const profitOnly = Boolean(input.profitTransferOnly);

  const initialSource = Math.max(0, input.sourceCorpus);
  let sourceBalance = initialSource;
  let targetBalance = 0;
  let transferredCumulative = 0;
  const schedule: StpResult['schedule'] = [];

  for (let year = 1; year <= years; year++) {
    for (let month = 1; month <= 12; month++) {
      sourceBalance *= 1 + sourceMonthlyRate;
      targetBalance *= 1 + targetMonthlyRate;

      let transfer = 0;
      if (profitOnly) {
        const profitAvailable = Math.max(0, sourceBalance - initialSource);
        transfer = profitAvailable;
      } else {
        transfer = Math.min(sourceBalance, Math.max(0, input.monthlyTransfer));
      }

      sourceBalance -= transfer;
      targetBalance += transfer;
      transferredCumulative += transfer;
    }

    schedule.push({
      year,
      sourceBalance,
      targetBalance,
      transferredCumulative,
      combinedValue: sourceBalance + targetBalance,
    });
  }

  return {
    sourceRemaining: sourceBalance,
    targetValue: targetBalance,
    totalTransferred: transferredCumulative,
    combinedValue: sourceBalance + targetBalance,
    schedule,
  };
}

export function calculateGoalPlan(input: GoalPlanInput): GoalPlanResult {
  const years = Math.max(1, Math.min(50, Math.round(input.years)));
  const inflation = Math.max(0, input.inflationPct) / 100;
  const expectedAnnual = Math.max(0, input.expectedReturnPct) / 100;
  const existing = Math.max(0, input.existingSavings ?? 0);
  const stepUpPct = Math.max(0, input.stepUpPct ?? 10);

  const inflationAdjustedTarget = input.targetAmountToday * Math.pow(1 + inflation, years);
  const existingSavingsFutureValue = existing * Math.pow(1 + expectedAnnual, years);
  const netTargetGap = Math.max(0, inflationAdjustedTarget - existingSavingsFutureValue);

  const monthlyRate = monthlyEffectiveRate(input.expectedReturnPct);
  const totalMonths = years * 12;

  let requiredMonthlySip = 0;
  if (netTargetGap > 0) {
    if (monthlyRate === 0) {
      requiredMonthlySip = netTargetGap / totalMonths;
    } else {
      const annuityFactor =
        ((Math.pow(1 + monthlyRate, totalMonths) - 1) / monthlyRate) * (1 + monthlyRate);
      requiredMonthlySip = netTargetGap / annuityFactor;
    }
  }

  // Binary search for initial monthly SIP when stepping up annually
  let requiredStepUpInitialSip = requiredMonthlySip;
  if (netTargetGap > 0 && stepUpPct > 0) {
    let low = 0;
    let high = netTargetGap;
    for (let i = 0; i < 60; i++) {
      const mid = (low + high) / 2;
      const sim = calculateSip({
        monthlyAmount: mid,
        annualReturnPct: input.expectedReturnPct,
        years,
        stepUpPct,
      });
      if (sim.maturityValue >= netTargetGap) {
        high = mid;
      } else {
        low = mid;
      }
    }
    requiredStepUpInitialSip = high;
  }

  const requiredLumpsumToday =
    netTargetGap > 0 ? netTargetGap / Math.pow(1 + expectedAnnual, years) : 0;

  const flatSipSim = calculateSip({
    monthlyAmount: requiredMonthlySip,
    annualReturnPct: input.expectedReturnPct,
    years,
  });

  const schedule: YearlyGrowthPoint[] = flatSipSim.schedule.map((pt) => {
    const existingAtYear = existing * Math.pow(1 + expectedAnnual, pt.year);
    return {
      year: pt.year,
      invested: pt.invested + existing,
      value: pt.value + existingAtYear,
      gains: pt.value + existingAtYear - (pt.invested + existing),
    };
  });

  return {
    inflationAdjustedTarget,
    existingSavingsFutureValue,
    netTargetGap,
    requiredMonthlySip,
    requiredStepUpInitialSip,
    requiredLumpsumToday,
    schedule,
  };
}

export function calculateElssTaxSavings(input: ElssInput): ElssResult {
  const eligible80C = Math.min(150000, Math.max(0, input.annualInvestment));
  const cessMultiplier = input.includeCess === false ? 1 : 1.04;
  const effectiveTaxRate = (Math.max(0, input.taxSlabPct) / 100) * cessMultiplier;
  const annualTaxSaved = eligible80C * effectiveTaxRate;
  const years = Math.max(3, Math.min(35, Math.round(input.years)));

  // Treat annual investment as monthly SIP equivalent for steady compounding estimate
  const sipResult = calculateSip({
    monthlyAmount: input.annualInvestment / 12,
    annualReturnPct: input.expectedReturnPct,
    years,
  });

  const totalTaxSavedOverHorizon = annualTaxSaved * years;
  const netOutOfPocketAnnual = Math.max(1, input.annualInvestment - annualTaxSaved);
  const netOutOfPocketTotal = netOutOfPocketAnnual * years;

  // Approximate post-tax-benefit IRR boost
  let effectiveReturnBoostPct = 0;
  if (input.annualInvestment > 0 && netOutOfPocketTotal > 0 && sipResult.totalInvested > 0) {
    const baseMult = sipResult.maturityValue / sipResult.totalInvested;
    const boostedMult = sipResult.maturityValue / netOutOfPocketTotal;
    effectiveReturnBoostPct =
      (Math.pow(boostedMult, 1 / years) - Math.pow(baseMult, 1 / years)) * 100;
  }

  return {
    eligible80C,
    annualTaxSaved,
    totalTaxSavedOverHorizon,
    projectedCorpus: sipResult.maturityValue,
    effectiveReturnBoostPct,
    lockInNote: 'Each SIP/lumpsum ELSS tranche has an independent 3-year statutory lock-in under Section 80C (Old Tax Regime).',
  };
}

export interface CostOfDelayRow {
  delayYears: number;
  invested: number;
  maturityValue: number;
  wealthLost: number;
}

export function calculateCostOfDelay(
  monthlyAmount: number,
  annualReturnPct: number,
  targetHorizonYears: number,
): CostOfDelayRow[] {
  const base = calculateSip({
    monthlyAmount,
    annualReturnPct,
    years: targetHorizonYears,
  });

  return [0, 1, 3, 5]
    .filter((delay) => targetHorizonYears - delay >= 1)
    .map((delay) => {
      if (delay === 0) {
        return {
          delayYears: 0,
          invested: base.totalInvested,
          maturityValue: base.maturityValue,
          wealthLost: 0,
        };
      }
      const delayed = calculateSip({
        monthlyAmount,
        annualReturnPct,
        years: targetHorizonYears - delay,
      });
      return {
        delayYears: delay,
        invested: delayed.totalInvested,
        maturityValue: delayed.maturityValue,
        wealthLost: Math.max(0, base.maturityValue - delayed.maturityValue),
      };
    });
}

/**
 * Computes Extended Internal Rate of Return (XIRR) for irregular cashflows.
 * Outflows (investments) should be negative; inflows (redemptions/current value) positive.
 */
export function calculateXirr(cashflows: XirrCashflow[]): XirrResult {
  const valid = cashflows
    .filter((cf) => Number.isFinite(cf.amount) && cf.amount !== 0 && !Number.isNaN(Date.parse(cf.date)))
    .sort((a, b) => a.date.localeCompare(b.date));

  const totalInvested = valid
    .filter((cf) => cf.amount < 0)
    .reduce((sum, cf) => sum + Math.abs(cf.amount), 0);
  const totalInflows = valid
    .filter((cf) => cf.amount > 0)
    .reduce((sum, cf) => sum + cf.amount, 0);
  const netProfit = totalInflows - totalInvested;
  const absoluteReturnPct = totalInvested > 0 ? (netProfit / totalInvested) * 100 : 0;

  if (valid.length < 2 || totalInvested === 0 || totalInflows === 0) {
    return {
      xirrPct: null,
      converged: false,
      totalInvested,
      totalInflows,
      netProfit,
      absoluteReturnPct,
    };
  }

  const t0 = new Date(`${valid[0].date}T00:00:00Z`).getTime();
  const points = valid.map((cf) => ({
    amount: cf.amount,
    years: (new Date(`${cf.date}T00:00:00Z`).getTime() - t0) / (1000 * 60 * 60 * 24 * 365.25),
  }));

  if (points[points.length - 1].years === 0) {
    return {
      xirrPct: null,
      converged: false,
      totalInvested,
      totalInflows,
      netProfit,
      absoluteReturnPct,
    };
  }

  const npv = (rate: number): number =>
    points.reduce((acc, pt) => acc + pt.amount / Math.pow(1 + rate, pt.years), 0);

  const dNpv = (rate: number): number =>
    points.reduce((acc, pt) => {
      if (pt.years === 0) return acc;
      return acc - (pt.years * pt.amount) / Math.pow(1 + rate, pt.years + 1);
    }, 0);

  // Newton-Raphson across sensible starting guesses
  for (const initialGuess of [0.12, 0.05, 0.25, -0.1]) {
    let rate = initialGuess;
    for (let iter = 0; iter < 80; iter++) {
      const f = npv(rate);
      if (Math.abs(f) < 1e-6) {
        return {
          xirrPct: rate * 100,
          converged: true,
          totalInvested,
          totalInflows,
          netProfit,
          absoluteReturnPct,
        };
      }
      const df = dNpv(rate);
      if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
      const next = rate - f / df;
      if (!Number.isFinite(next) || next <= -0.999 || next > 50) break;
      if (Math.abs(next - rate) < 1e-8) {
        return {
          xirrPct: next * 100,
          converged: true,
          totalInvested,
          totalInflows,
          netProfit,
          absoluteReturnPct,
        };
      }
      rate = next;
    }
  }

  // Bisection fallback on [-0.95, 10]
  let low = -0.95;
  let high = 10.0;
  let fLow = npv(low);
  const fHigh = npv(high);
  if (fLow * fHigh <= 0) {
    for (let iter = 0; iter < 120; iter++) {
      const mid = (low + high) / 2;
      const fMid = npv(mid);
      if (Math.abs(fMid) < 1e-6 || high - low < 1e-8) {
        return {
          xirrPct: mid * 100,
          converged: true,
          totalInvested,
          totalInflows,
          netProfit,
          absoluteReturnPct,
        };
      }
      if (fLow * fMid <= 0) {
        high = mid;
      } else {
        low = mid;
        fLow = fMid;
      }
    }
  }

  return {
    xirrPct: null,
    converged: false,
    totalInvested,
    totalInflows,
    netProfit,
    absoluteReturnPct,
  };
}
