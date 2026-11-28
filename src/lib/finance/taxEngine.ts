import {
  addMonthsIso,
  getFinancialYearLabel,
} from '@/lib/formatters';
import { auditDiversificationSimulation } from '@/lib/verification/portfolioAuditor';
import type {
  AssetClass,
  BucketAllocation,
  DiversificationSimInput,
  DiversificationSimResult,
  EndingLotSnapshot,
  FyTaxSummaryRow,
  MonthlySwpDetailRow,
  SimYearlyRow,
} from '~types/finance';

interface FifoLot {
  purchaseDate: string;
  units: number;
  costPerUnit: number;
  grandfatheredPreApr2023: boolean;
}

interface BucketRuntime {
  config: BucketAllocation;
  nav: number;
  monthlyRate: number;
  lots: FifoLot[];
}

function getBucketBalance(bucket: BucketRuntime): number {
  return bucket.lots.reduce((sum, lot) => sum + lot.units * bucket.nav, 0);
}

function isEquityTaxed(assetClass: AssetClass): boolean {
  return assetClass === 'equity' || assetClass === 'hybrid_equity';
}

function isHeldMoreThanMonths(
  purchaseDate: string,
  redemptionDate: string,
  months: number,
): boolean {
  return addMonthsIso(purchaseDate, months) < redemptionDate;
}

function diffCalendarMonths(startIso: string, endIso: string): number {
  const [sy, sm, sd] = startIso.split('-').map(Number);
  const [ey, em, ed] = endIso.split('-').map(Number);
  if (!sy || !ey) return 0;
  let months = (ey - sy) * 12 + (em - sm);
  if (ed < sd) {
    const endMonthDays = new Date(Date.UTC(ey, em, 0)).getUTCDate();
    if (ed < endMonthDays) months -= 1;
  }
  return Math.max(0, months);
}

/**
 * Deterministic multi-bucket portfolio simulator with FIFO lot redemption,
 * accurate pre-SWP deferral dates, optional annual rebalancing, and Indian FY 2024-26 tax rules.
 */
export function simulateDiversifiedSwpPortfolio(
  input: DiversificationSimInput,
): DiversificationSimResult {
  const totalAllocationPct = input.buckets.reduce((s, b) => s + b.allocationPct, 0);
  const scaleFactor = totalAllocationPct > 0 ? 100 / totalAllocationPct : 0;
  const cessMultiplier = input.includeCess ? 1.04 : 1;
  const taxPaymentMode = input.taxPaymentMode ?? 'external_cash';
  const effectiveSwpStartDate =
    input.swpStartDate < input.startDate ? input.startDate : input.swpStartDate;

  const runtimes: BucketRuntime[] = input.buckets.map((bucket) => {
    const initialCapital = input.initialAmount * ((bucket.allocationPct * scaleFactor) / 100);
    const annualDecimal = bucket.expectedReturnPct / 100;
    const monthlyRate = Math.pow(1 + annualDecimal, 1 / 12) - 1;
    const isInitialGrandfathered =
      bucket.purchasedBeforeApr2023 ?? input.startDate < '2023-04-01';
    return {
      config: bucket,
      nav: 100,
      monthlyRate,
      lots:
        initialCapital > 0
          ? [
              {
                purchaseDate: input.startDate,
                units: initialCapital / 100,
                costPerUnit: 100,
                grandfatheredPreApr2023: isInitialGrandfathered,
              },
            ]
          : [],
    };
  });

  const fyBuckets = new Map<
    string,
    {
      totalWithdrawals: number;
      ltcgGains: number;
      stcgGains: number;
      slabGains: number;
      ltcgExemptionRemaining: number;
      ltcgTax: number;
      stcgTax: number;
      slabTax: number;
    }
  >();

  const ensureFy = (fy: string) => {
    const existing = fyBuckets.get(fy);
    if (existing) return existing;
    const created = {
      totalWithdrawals: 0,
      ltcgGains: 0,
      stcgGains: 0,
      slabGains: 0,
      ltcgExemptionRemaining: input.equityLtcgExemptionInr,
      ltcgTax: 0,
      stcgTax: 0,
      slabTax: 0,
    };
    fyBuckets.set(fy, created);
    return created;
  };

  const yearlyRows: SimYearlyRow[] = [];
  const swpDetailsByYear: Record<number, MonthlySwpDetailRow[]> = {};
  let totalSwpWithdrawn = 0;
  let totalTaxesPaid = 0;
  let totalCapitalGains = 0;
  let swpDepleted = false;
  let swpStartedMonthCount = 0;

  const redeemFromBucket = (
    bucket: BucketRuntime,
    requestedInr: number,
    dateIso: string,
    yearIdx: number,
    labelSuffix = '',
  ): number => {
    const balance = getBucketBalance(bucket);
    if (balance <= 0.01 || requestedInr <= 0.01) return 0;

    const actualAmount = Math.min(balance, requestedInr);
    let unitsToSell = actualAmount / bucket.nav;
    let totalCostBasis = 0;
    let weightedHoldingMonths = 0;
    let unitsSold = 0;

    let lotEquityLtcgGain = 0;
    let lotOtherLtcgGain = 0;
    let lotStcgGain = 0;
    let lotSlabGain = 0;

    while (unitsToSell > 1e-8 && bucket.lots.length > 0) {
      const lot = bucket.lots[0];
      const consumedUnits = Math.min(lot.units, unitsToSell);
      const proceeds = consumedUnits * bucket.nav;
      const cost = consumedUnits * lot.costPerUnit;
      const gain = Math.max(0, proceeds - cost);
      const holdingMonths = diffCalendarMonths(lot.purchaseDate, dateIso);

      totalCostBasis += cost;
      weightedHoldingMonths += holdingMonths * consumedUnits;
      unitsSold += consumedUnits;

      const ac = bucket.config.assetClass;
      if (isEquityTaxed(ac)) {
        if (isHeldMoreThanMonths(lot.purchaseDate, dateIso, 12)) {
          lotEquityLtcgGain += gain;
        } else {
          lotStcgGain += gain;
        }
      } else if (ac === 'gold') {
        if (isHeldMoreThanMonths(lot.purchaseDate, dateIso, 24)) {
          lotOtherLtcgGain += gain;
        } else {
          lotSlabGain += gain;
        }
      } else if (ac === 'hybrid_debt') {
        const eligibleDate =
          dateIso >= '2025-04-01' ||
          (lot.grandfatheredPreApr2023 && dateIso >= '2024-07-23');
        if (eligibleDate && isHeldMoreThanMonths(lot.purchaseDate, dateIso, 24)) {
          lotOtherLtcgGain += gain;
        } else {
          lotSlabGain += gain;
        }
      } else {
        // 'debt'
        if (
          lot.grandfatheredPreApr2023 &&
          dateIso >= '2024-07-23' &&
          isHeldMoreThanMonths(lot.purchaseDate, dateIso, 24)
        ) {
          lotOtherLtcgGain += gain;
        } else {
          lotSlabGain += gain;
        }
      }

      lot.units -= consumedUnits;
      unitsToSell -= consumedUnits;
      if (lot.units <= 1e-8) {
        bucket.lots.shift();
      }
    }

    const avgHoldingMonths = unitsSold > 0 ? Math.round(weightedHoldingMonths / unitsSold) : 0;
    const gainTotal = Math.max(0, actualAmount - totalCostBasis);
    const fy = getFinancialYearLabel(dateIso);
    const fyState = ensureFy(fy);

    const exemptUsed = Math.min(fyState.ltcgExemptionRemaining, lotEquityLtcgGain);
    fyState.ltcgExemptionRemaining -= exemptUsed;
    const taxableEquityLtcg = Math.max(0, lotEquityLtcgGain - exemptUsed);
    const taxableLtcg = taxableEquityLtcg + lotOtherLtcgGain;
    const totalLotLtcgGain = lotEquityLtcgGain + lotOtherLtcgGain;

    const ltcgTax = taxableLtcg * 0.125 * cessMultiplier;
    const stcgTax = lotStcgGain * 0.2 * cessMultiplier;
    const slabTax = lotSlabGain * (input.investorSlabRatePct / 100) * cessMultiplier;
    const taxAmount = ltcgTax + stcgTax + slabTax;

    fyState.totalWithdrawals += actualAmount;
    fyState.ltcgGains += totalLotLtcgGain;
    fyState.stcgGains += lotStcgGain;
    fyState.slabGains += lotSlabGain;
    fyState.ltcgTax += ltcgTax;
    fyState.stcgTax += stcgTax;
    fyState.slabTax += slabTax;

    totalCapitalGains += gainTotal;
    totalTaxesPaid += taxAmount;

    let taxCategory: MonthlySwpDetailRow['taxCategory'] = 'EXEMPT';
    if (lotSlabGain > 0 && totalLotLtcgGain === 0 && lotStcgGain === 0) {
      taxCategory = 'SLAB RATE';
    } else if (lotStcgGain > 0 && taxableLtcg === 0 && lotSlabGain === 0) {
      taxCategory = 'STCG (20%)';
    } else if (taxableLtcg > 0 && lotStcgGain === 0 && lotSlabGain === 0) {
      taxCategory = 'LTCG (12.5%)';
    } else if (taxAmount > 0) {
      if (ltcgTax >= stcgTax && ltcgTax >= slabTax) taxCategory = 'LTCG (12.5%)';
      else if (stcgTax >= slabTax) taxCategory = 'STCG (20%)';
      else taxCategory = 'SLAB RATE';
    }

    const effectiveRatePct = gainTotal > 0 ? (taxAmount / gainTotal) * 100 : 0;

    swpDetailsByYear[yearIdx].push({
      year: yearIdx,
      date: dateIso,
      financialYear: fy,
      bucketLabel: labelSuffix ? `${bucket.config.label} ${labelSuffix}` : bucket.config.label,
      amount: actualAmount,
      holdingMonths: avgHoldingMonths,
      taxCategory,
      capitalGains: gainTotal,
      taxRatePct: effectiveRatePct,
      taxAmount,
    });

    return actualAmount;
  };

  for (let year = 1; year <= input.simulationYears; year++) {
    swpDetailsByYear[year] = [];
    let yearSwp = 0;
    const prevFyTotals = Array.from(fyBuckets.values()).reduce(
      (s, row) => s + row.ltcgTax + row.stcgTax + row.slabTax,
      0,
    );

    for (let month = 1; month <= 12; month++) {
      const simMonthIndex = (year - 1) * 12 + month;
      const currentIso = addMonthsIso(input.startDate, simMonthIndex);

      // 1. Compound NAV of every bucket monthly
      for (const bucket of runtimes) {
        bucket.nav *= 1 + bucket.monthlyRate;
      }

      // 2. Process SWP only if enabled and simulation date >= effectiveSwpStartDate
      if (input.enableSwp && currentIso >= effectiveSwpStartDate) {
        const swpYearIdx = Math.floor(swpStartedMonthCount / 12);
        const monthlyTargetDraw =
          input.initialMonthlySwp * Math.pow(1 + input.annualSwpIncreasePct / 100, swpYearIdx);
        swpStartedMonthCount++;

        let remainingNeed = monthlyTargetDraw;
        const totalBeforeDraw = runtimes.reduce((s, b) => s + getBucketBalance(b), 0);

        const debtFirstRank = (ac: AssetClass): number =>
          ac === 'debt' ? 0 : ac === 'hybrid_debt' ? 1 : ac === 'gold' ? 2 : ac === 'hybrid_equity' ? 3 : 4;

        if (input.swpSourceOrder === 'proportional' && totalBeforeDraw > 0) {
          for (const bucket of runtimes) {
            const share = getBucketBalance(bucket) / totalBeforeDraw;
            const drawn = redeemFromBucket(bucket, monthlyTargetDraw * share, currentIso, year);
            remainingNeed -= drawn;
            yearSwp += drawn;
            totalSwpWithdrawn += drawn;
          }
        } else if (input.swpSourceOrder === 'rebalance_equity_to_debt' && totalBeforeDraw > 0) {
          const postDrawTotal = Math.max(0, totalBeforeDraw - monthlyTargetDraw);
          const equityFirstOrder = [...runtimes].sort(
            (a, b) => debtFirstRank(b.config.assetClass) - debtFirstRank(a.config.assetClass),
          );
          if (totalAllocationPct > 0) {
            for (const bucket of equityFirstOrder) {
              if (remainingNeed <= 0.01) break;
              const targetBalance = postDrawTotal * ((bucket.config.allocationPct * scaleFactor) / 100);
              const excess = Math.max(0, getBucketBalance(bucket) - targetBalance);
              if (excess > 0.01) {
                const drawn = redeemFromBucket(bucket, Math.min(remainingNeed, excess), currentIso, year);
                remainingNeed -= drawn;
                yearSwp += drawn;
                totalSwpWithdrawn += drawn;
              }
            }
          }
          if (remainingNeed > 0.01) {
            const fallbackOrder = [...runtimes].sort(
              (a, b) => debtFirstRank(a.config.assetClass) - debtFirstRank(b.config.assetClass),
            );
            for (const bucket of fallbackOrder) {
              if (remainingNeed <= 0.01) break;
              const drawn = redeemFromBucket(bucket, remainingNeed, currentIso, year);
              remainingNeed -= drawn;
              yearSwp += drawn;
              totalSwpWithdrawn += drawn;
            }
          }
        } else {
          // Debt / cash-like buckets first, then hybrid, then equity
          const priorityOrder = [...runtimes].sort(
            (a, b) => debtFirstRank(a.config.assetClass) - debtFirstRank(b.config.assetClass),
          );

          for (const bucket of priorityOrder) {
            if (remainingNeed <= 0.01) break;
            const drawn = redeemFromBucket(bucket, remainingNeed, currentIso, year);
            remainingNeed -= drawn;
            yearSwp += drawn;
            totalSwpWithdrawn += drawn;
          }
        }

        if (remainingNeed > 1) {
          swpDepleted = true;
        }
      }
    }

    // 3. Optional Annual Rebalance (trims overweight buckets & buys underweight buckets as new FIFO lots)
    const yearEndIso = addMonthsIso(input.startDate, year * 12);
    if (input.annualRebalance && totalAllocationPct > 0) {
      const totalPortfolio = runtimes.reduce((s, b) => s + getBucketBalance(b), 0);
      if (totalPortfolio > 0) {
        const overweight = runtimes.filter(
          (b) => getBucketBalance(b) > totalPortfolio * ((b.config.allocationPct * scaleFactor) / 100) + 1,
        );
        const underweight = runtimes.filter(
          (b) => getBucketBalance(b) < totalPortfolio * ((b.config.allocationPct * scaleFactor) / 100) - 1,
        );

        let rebalanceCash = 0;
        for (const bucket of overweight) {
          const targetVal = totalPortfolio * ((bucket.config.allocationPct * scaleFactor) / 100);
          const excess = getBucketBalance(bucket) - targetVal;
          if (excess > 100) {
            rebalanceCash += redeemFromBucket(bucket, excess, yearEndIso, year);
          }
        }
        if (rebalanceCash > 0 && underweight.length > 0) {
          const totalDeficit = underweight.reduce(
            (s, b) =>
              s +
              Math.max(0, totalPortfolio * ((b.config.allocationPct * scaleFactor) / 100) - getBucketBalance(b)),
            0,
          );
          if (totalDeficit > 0) {
            for (const bucket of underweight) {
              const deficit = Math.max(
                0,
                totalPortfolio * ((bucket.config.allocationPct * scaleFactor) / 100) - getBucketBalance(bucket),
              );
              const buyAmount = rebalanceCash * (deficit / totalDeficit);
              if (buyAmount > 0) {
                bucket.lots.push({
                  purchaseDate: yearEndIso,
                  units: buyAmount / bucket.nav,
                  costPerUnit: bucket.nav,
                  grandfatheredPreApr2023: yearEndIso < '2023-04-01',
                });
              }
            }
          }
        }
      }
    }

    const midYearFyTotals = Array.from(fyBuckets.values()).reduce(
      (s, row) => s + row.ltcgTax + row.stcgTax + row.slabTax,
      0,
    );
    const accruedYearTaxBeforeSettlement = Math.max(0, midYearFyTotals - prevFyTotals);

    // 4. In 'from_portfolio' mode, settle accrued annual capital gains tax out of portfolio buckets at year-end
    // so tax outflows exit compounding cleanly rather than only subtracting at horizon end.
    if (taxPaymentMode === 'from_portfolio' && accruedYearTaxBeforeSettlement > 1) {
      let taxRemainingToFund = accruedYearTaxBeforeSettlement;
      const debtFirstRank = (ac: AssetClass): number =>
        ac === 'debt' ? 0 : ac === 'hybrid_debt' ? 1 : ac === 'gold' ? 2 : ac === 'hybrid_equity' ? 3 : 4;
      const settlementOrder = [...runtimes].sort(
        (a, b) => debtFirstRank(a.config.assetClass) - debtFirstRank(b.config.assetClass),
      );
      for (const bucket of settlementOrder) {
        if (taxRemainingToFund <= 1) break;
        const drawn = redeemFromBucket(bucket, taxRemainingToFund, yearEndIso, year, '(Tax Provision)');
        taxRemainingToFund -= drawn;
      }
    }

    const bucketBalances: Record<string, number> = {};
    let debtTotal = 0;
    let equityTotal = 0;
    let otherTotal = 0;
    for (const bucket of runtimes) {
      const val = getBucketBalance(bucket);
      bucketBalances[bucket.config.id] = val;
      if (bucket.config.assetClass === 'debt' || bucket.config.assetClass === 'hybrid_debt') {
        debtTotal += val;
      } else if (isEquityTaxed(bucket.config.assetClass)) {
        equityTotal += val;
      } else {
        otherTotal += val;
      }
    }

    const grossPortfolioValue = debtTotal + equityTotal + otherTotal;
    const currentFyTotals = Array.from(fyBuckets.values()).reduce(
      (s, row) => s + row.ltcgTax + row.stcgTax + row.slabTax,
      0,
    );
    const annualTax = Math.max(0, currentFyTotals - prevFyTotals);
    const postTaxCumulativeValue =
      taxPaymentMode === 'from_portfolio'
        ? grossPortfolioValue
        : Math.max(0, grossPortfolioValue - totalTaxesPaid);

    yearlyRows.push({
      year,
      calendarEndDate: yearEndIso,
      bucketBalances,
      debtTotal,
      equityTotal,
      otherTotal,
      annualSwp: yearSwp,
      annualTax,
      grossPortfolioValue,
      postTaxCumulativeValue,
    });
  }

  const fyTaxRows: FyTaxSummaryRow[] = Array.from(fyBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([financialYear, data]) => {
      const totalCapitalGainsFy = data.ltcgGains + data.stcgGains + data.slabGains;
      const exemptionUsed = Math.max(0, input.equityLtcgExemptionInr - data.ltcgExemptionRemaining);
      const totalTax = data.ltcgTax + data.stcgTax + data.slabTax;
      return {
        financialYear,
        totalWithdrawals: data.totalWithdrawals,
        totalCapitalGains: totalCapitalGainsFy,
        ltcgGains: data.ltcgGains,
        stcgGains: data.stcgGains,
        slabGains: data.slabGains,
        ltcgExemptionUsed: exemptionUsed,
        ltcgTax: data.ltcgTax,
        stcgTax: data.stcgTax,
        slabTax: data.slabTax,
        totalTax,
      };
    });

  const finalRow = yearlyRows[yearlyRows.length - 1];
  const finalPortfolioValue = finalRow?.grossPortfolioValue ?? 0;
  const horizonEndIso = addMonthsIso(input.startDate, input.simulationYears * 12);

  const endingLots: EndingLotSnapshot[] = runtimes.flatMap((bucket) =>
    bucket.lots
      .filter((lot) => lot.units > 1e-6)
      .map((lot) => {
        const currentValue = lot.units * bucket.nav;
        const costTotal = lot.units * lot.costPerUnit;
        const holdingMonths = diffCalendarMonths(lot.purchaseDate, horizonEndIso);
        const ac = bucket.config.assetClass;
        let taxStatus: EndingLotSnapshot['taxStatus'] = 'SLAB RATE';
        if (isEquityTaxed(ac)) {
          taxStatus = isHeldMoreThanMonths(lot.purchaseDate, horizonEndIso, 12)
            ? 'LTCG (12.5%)'
            : 'STCG (20%)';
        } else if (ac === 'gold') {
          taxStatus = isHeldMoreThanMonths(lot.purchaseDate, horizonEndIso, 24)
            ? 'LTCG (12.5%)'
            : 'SLAB RATE';
        } else if (ac === 'hybrid_debt') {
          const eligibleDate =
            horizonEndIso >= '2025-04-01' ||
            (lot.grandfatheredPreApr2023 && horizonEndIso >= '2024-07-23');
          taxStatus =
            eligibleDate && isHeldMoreThanMonths(lot.purchaseDate, horizonEndIso, 24)
              ? 'LTCG (12.5%)'
              : 'SLAB RATE';
        } else if (
          lot.grandfatheredPreApr2023 &&
          horizonEndIso >= '2024-07-23' &&
          isHeldMoreThanMonths(lot.purchaseDate, horizonEndIso, 24)
        ) {
          taxStatus = 'LTCG (12.5%)';
        }

        return {
          bucketId: bucket.config.id,
          bucketLabel: bucket.config.label,
          assetClass: ac,
          purchaseDate: lot.purchaseDate,
          units: lot.units,
          costPerUnit: lot.costPerUnit,
          currentNav: bucket.nav,
          currentValue,
          unrealizedGain: currentValue - costTotal,
          holdingMonths,
          grandfatheredPreApr2023: lot.grandfatheredPreApr2023,
          taxStatus,
        };
      }),
  );

  const netAfterTaxWealth =
    taxPaymentMode === 'from_portfolio'
      ? finalPortfolioValue
      : Math.max(0, finalPortfolioValue - totalTaxesPaid);
  const cumulativeNetWealth =
    taxPaymentMode === 'from_portfolio'
      ? finalPortfolioValue + totalSwpWithdrawn
      : Math.max(0, finalPortfolioValue + totalSwpWithdrawn - totalTaxesPaid);

  const partialResult: Omit<DiversificationSimResult, 'auditFindings'> = {
    yearlyRows,
    fyTaxRows,
    swpDetailsByYear,
    finalPortfolioValue,
    totalSwpWithdrawn,
    totalTaxesPaid,
    totalCapitalGains,
    netAfterTaxWealth,
    cumulativeNetWealth,
    endingLots,
    swpDepleted,
  };

  return {
    ...partialResult,
    auditFindings: auditDiversificationSimulation(input, partialResult),
  };
}
