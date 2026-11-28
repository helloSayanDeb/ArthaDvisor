import { formatInr, formatInrCompact } from '@/lib/formatters';
import type {
  AuditFinding,
  CorrelationMatrixResult,
  DiversificationSimInput,
  DiversificationSimResult,
} from '~types/finance';
import type { OverlapPairResult } from '~types/holdings';
import type { PortfolioHoldingItem } from '~types/portfolio';

/**
 * Deterministic local verification & advisory engine (zero external AI API keys).
 * Audits tax efficiency, SWP depletion risk, overlap redundancy, and plan hygiene.
 */
export function auditDiversificationSimulation(
  input: DiversificationSimInput,
  result: Omit<DiversificationSimResult, 'auditFindings'>,
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (result.swpDepleted) {
    findings.push({
      id: 'sim-depletion',
      severity: 'critical',
      code: 'CORPUS_DEPLETION',
      title: 'SWP exhausts portfolio before simulation horizon',
      detail: `Your withdrawal stream (${formatInr(input.initialMonthlySwp)}/mo growing at ${input.annualSwpIncreasePct}% p.a.) depletes available funds prior to Year ${input.simulationYears}.`,
      metricLabel: `Final Balance: ${formatInrCompact(result.finalPortfolioValue)}`,
      recommendation:
        'Reduce initial monthly withdrawal below 5.5% annualized rate, increase SWP deferral gap, or enable annual equity-to-debt rebalancing.',
    });
  } else if (input.enableSwp && input.initialAmount > 0) {
    const initialAnnualRate = ((input.initialMonthlySwp * 12) / input.initialAmount) * 100;
    if (initialAnnualRate > 7) {
      findings.push({
        id: 'sim-high-swp-rate',
        severity: 'warning',
        code: 'HIGH_WITHDRAWAL_RATE',
        title: 'Elevated sequence-of-returns withdrawal rate',
        detail: `Initial SWP draws ${initialAnnualRate.toFixed(1)}% of corpus in Year 1. Real equity drawdowns early in retirement can permanently impair longevity.`,
        metricLabel: `${initialAnnualRate.toFixed(1)}% / yr`,
        recommendation: 'Target a 4.0%–6.0% initial annual withdrawal rate with at least 2–3 years of SWP buffered in Liquid/Debt.',
      });
    } else {
      findings.push({
        id: 'sim-sustainable-swp',
        severity: 'pass',
        code: 'SUSTAINABLE_SWP',
        title: 'SWP withdrawal rate stays within sustainable corridor',
        detail: `Initial withdrawal rate of ${initialAnnualRate.toFixed(1)}% preserves ending corpus of ${formatInrCompact(result.finalPortfolioValue)}.`,
        metricLabel: `${initialAnnualRate.toFixed(1)}% / yr`,
        recommendation: 'Keep annual step-up aligned with household inflation.',
      });
    }
  }

  const debtBucketPct = input.buckets
    .filter((b) => b.assetClass === 'debt' || b.assetClass === 'hybrid_debt')
    .reduce((s, b) => s + b.allocationPct, 0);

  if (debtBucketPct > 0 && input.investorSlabRatePct >= 20 && input.enableSwp) {
    const totalSlabTax = result.fyTaxRows.reduce((s, r) => s + r.slabTax, 0);
    if (totalSlabTax > 0) {
      findings.push({
        id: 'sim-debt-slab-tax',
        severity: 'warning',
        code: 'DEBT_SLAB_TAX_DRAG',
        title: 'Debt SWP taxed at marginal income slab rate',
        detail: `Post-April 2023 Debt mutual fund gains are taxed at your ${input.investorSlabRatePct}% slab rate, generating ${formatInr(totalSlabTax)} in cumulative slab tax.`,
        metricLabel: formatInrCompact(totalSlabTax),
        recommendation:
          'Compare Arbitrage or Equity Savings funds (≥65% equity taxation: 12.5% LTCG + ₹1.25L FY exemption) for 3+ year low-volatility SWP buckets.',
      });
    }
  }

  const highAdvanceTaxYears = result.fyTaxRows.filter((r) => r.totalTax > 10000);
  if (highAdvanceTaxYears.length > 0) {
    findings.push({
      id: 'sim-advance-tax',
      severity: 'opportunity',
      code: 'ADVANCE_TAX_THRESHOLD',
      title: `${highAdvanceTaxYears.length} FY(s) exceed ₹10,000 advance tax threshold`,
      detail: `Mutual funds do not deduct TDS on resident redemptions; quarterly advance tax (Jun/Sep/Dec/Mar) applies when annual capital gains tax exceeds ₹10,000.`,
      metricLabel: `${highAdvanceTaxYears.length} FYs`,
      recommendation: 'Schedule quarterly advance tax installments or stagger redemptions across March/April FY boundaries.',
    });
  }

  const totalExemptionUnused = result.fyTaxRows.reduce(
    (s, r) => s + Math.max(0, input.equityLtcgExemptionInr - r.ltcgExemptionUsed),
    0,
  );
  if (totalExemptionUnused > 200000 && !input.annualRebalance) {
    findings.push({
      id: 'sim-ltcg-harvest',
      severity: 'opportunity',
      code: 'UNUSED_LTCG_HARVEST',
      title: 'Annual ₹1.25L equity LTCG tax-free limit under-utilized',
      detail: `Enabling annual rebalancing or tax-gain harvesting can step up equity cost basis tax-free using unused ₹1.25L annual LTCG exemptions.`,
      metricLabel: '₹1.25L / FY',
      recommendation: 'Toggle "Annual Rebalancing" or harvest LTCG each March to permanently reduce future tax drag.',
    });
  }

  return findings;
}

export function auditPortfolioXRay(
  holdings: PortfolioHoldingItem[],
  overlapPairs: OverlapPairResult[],
  correlation?: CorrelationMatrixResult,
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  if (holdings.length === 0) return findings;

  const totalValue = holdings.reduce((s, h) => s + h.marketValue, 0);
  const regularPlans = holdings.filter((h) => h.planType === 'Regular');
  if (regularPlans.length > 0) {
    const regularValue = regularPlans.reduce((s, h) => s + h.marketValue, 0);
    const estAnnualCommissionDrag = regularValue * 0.0085; // ~0.85% average regular vs direct TER gap
    findings.push({
      id: 'xray-regular-plans',
      severity: 'critical',
      code: 'REGULAR_PLAN_COMMISSION_DRAG',
      title: `${regularPlans.length} Regular plan(s) detected in portfolio`,
      detail: `${formatInr(regularValue)} sits in Regular plans, costing an estimated ${formatInr(estAnnualCommissionDrag)}/year in embedded distributor trail commissions.`,
      metricLabel: `~${formatInrCompact(estAnnualCommissionDrag)}/yr drag`,
      recommendation: 'Evaluate switching Regular units that are past exit-load and >12m LTCG windows into Direct plans.',
    });
  } else {
    findings.push({
      id: 'xray-all-direct',
      severity: 'pass',
      code: 'DIRECT_PLAN_HYGIENE',
      title: '100% Direct plan hygiene confirmed',
      detail: 'All mapped holdings use Direct growth/IDCW variants with zero distributor trail fee leakage.',
      recommendation: 'Maintain Direct plan selection for future SIP additions.',
    });
  }

  const equityHoldings = holdings.filter(
    (h) =>
      h.category.toLowerCase().includes('equity') ||
      h.category.toLowerCase().includes('elss') ||
      h.category.toLowerCase().includes('flexi') ||
      h.category.toLowerCase().includes('cap'),
  );
  if (equityHoldings.length > 6) {
    findings.push({
      id: 'xray-over-diversified',
      severity: 'warning',
      code: 'PORTFOLIO_CLUTTER',
      title: `High scheme count (${equityHoldings.length} equity funds)`,
      detail: 'Holding more than 5–6 equity funds typically creates benchmark-hugging closet indexing with higher monitoring overhead.',
      metricLabel: `${equityHoldings.length} schemes`,
      recommendation: 'Consolidate overlapping category schemes into 3–5 core + satellite holdings.',
    });
  }

  const highStockOverlap = overlapPairs.filter((p) => p.overlapPct >= 35);
  if (highStockOverlap.length > 0) {
    const worst = [...highStockOverlap].sort((a, b) => b.overlapPct - a.overlapPct)[0];
    findings.push({
      id: 'xray-stock-overlap',
      severity: 'warning',
      code: 'HIGH_STOCK_OVERLAP',
      title: `Significant stock duplication (${worst.overlapPct.toFixed(1)}% overlap)`,
      detail: `${worst.schemeNameA} and ${worst.schemeNameB} share ${worst.commonStockCount} common stocks representing ${worst.overlapPct.toFixed(1)}% portfolio weight overlap.`,
      metricLabel: `${worst.overlapPct.toFixed(1)}% overlap`,
      recommendation: 'Merge or replace one fund with an uncorrelated style (e.g., Mid/Small Cap, Value, or International) to improve diversification.',
    });
  }

  if (correlation && correlation.matrix.length > 1) {
    let maxCorr = -1;
    let pairNames = '';
    for (let i = 0; i < correlation.matrix.length; i++) {
      for (let j = i + 1; j < correlation.matrix.length; j++) {
        if (correlation.matrix[i][j] > maxCorr) {
          maxCorr = correlation.matrix[i][j];
          pairNames = `${correlation.schemeNames[i]} × ${correlation.schemeNames[j]}`;
        }
      }
    }
    if (maxCorr > 0.88) {
      findings.push({
        id: 'xray-high-correlation',
        severity: 'warning',
        code: 'HIGH_NAV_CORRELATION',
        title: `Near-identical daily return co-movement (${maxCorr.toFixed(2)})`,
        detail: `${pairNames} moved with ${maxCorr.toFixed(2)} daily log-return correlation over ${correlation.overlappingDays} trading days.`,
        metricLabel: `r = ${maxCorr.toFixed(2)}`,
        recommendation: 'Pair high-correlation equity funds with Debt, Gold, or distinct factor exposures to dampen portfolio drawdowns.',
      });
    }
  }

  const totalUnrealizedGain = holdings.reduce(
    (s, h) => s + Math.max(0, h.marketValue - h.costValue),
    0,
  );
  if (totalValue > 0 && totalUnrealizedGain > 0 && totalUnrealizedGain <= 125000) {
    findings.push({
      id: 'xray-harvest-window',
      severity: 'opportunity',
      code: 'LTCG_HARVEST_HEADROOM',
      title: 'Unrealized gains fit inside ₹1.25L annual LTCG exemption',
      detail: `Estimated unrealized gains of ${formatInr(totalUnrealizedGain)} across holdings fall below ₹1,25,000.`,
      metricLabel: formatInrCompact(totalUnrealizedGain),
      recommendation: 'For units held >12 months, consider March tax-gain harvesting (sell & rebuy) to reset cost basis tax-free.',
    });
  }

  return findings;
}
