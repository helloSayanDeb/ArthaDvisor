import { addMonthsIso, diffDaysIso } from '@/lib/formatters';
import { calculateXirr } from '@/lib/finance/calculators';
import type {
  CorrelationMatrixResult,
  RiskMetricsResult,
  RollingHistogramBucket,
  RollingReturnObservation,
  RollingReturnsResult,
  TrailingReturnSummary,
  XirrCashflow,
} from '~types/finance';
import type { NavPoint } from '~types/mf';

export function parseUpstreamNavDate(ddMmYyyy: string): string | null {
  const parts = ddMmYyyy.trim().split('-');
  if (parts.length !== 3) return null;
  const [dd, mm, yyyy] = parts;
  if (dd.length !== 2 || mm.length !== 2 || yyyy.length !== 4) return null;
  return `${yyyy}-${mm}-${dd}`;
}

export function normalizeNavSeries(
  rawData: Array<{ date: string; nav: string | number }>,
): NavPoint[] {
  const seen = new Map<string, NavPoint>();
  for (const row of rawData) {
    const iso = parseUpstreamNavDate(row.date);
    const nav = typeof row.nav === 'number' ? row.nav : Number.parseFloat(row.nav);
    if (!iso || !Number.isFinite(nav) || nav <= 0) continue;
    seen.set(iso, { date: iso, rawDate: row.date, nav });
  }
  return Array.from(seen.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/** Binary search for latest NAV on or before targetIso. */
export function findNavOnOrBefore(series: NavPoint[], targetIso: string): NavPoint | null {
  if (series.length === 0) return null;
  if (targetIso < series[0].date) return null;
  let low = 0;
  let high = series.length - 1;
  let best = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (series[mid].date <= targetIso) {
      best = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return series[best] ?? null;
}

/** Binary search for earliest NAV on or after targetIso. */
export function findNavOnOrAfter(series: NavPoint[], targetIso: string): NavPoint | null {
  if (series.length === 0) return null;
  if (targetIso > series[series.length - 1].date) return null;
  let low = 0;
  let high = series.length - 1;
  let best = series.length - 1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (series[mid].date >= targetIso) {
      best = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return series[best] ?? null;
}

export function computeCagrOrAbsolute(
  startNav: number,
  endNav: number,
  startIso: string,
  endIso: string,
): number | null {
  if (startNav <= 0 || endNav <= 0) return null;
  const days = diffDaysIso(startIso, endIso);
  if (days <= 0) return null;
  if (days < 365) {
    return ((endNav - startNav) / startNav) * 100;
  }
  const years = days / 365.25;
  return (Math.pow(endNav / startNav, 1 / years) - 1) * 100;
}

export function calculateTrailingReturns(series: NavPoint[]): TrailingReturnSummary {
  if (series.length === 0) {
    return {
      return1M: null,
      return3M: null,
      return6M: null,
      return1Y: null,
      return3Y: null,
      return5Y: null,
      return10Y: null,
      returnInception: null,
      startDate: '',
      endDate: '',
      latestNav: 0,
    };
  }

  const first = series[0];
  const latest = series[series.length - 1];

  const lookbackMonths = (months: number): number | null => {
    const anchor = addMonthsIso(latest.date, -months);
    const point = findNavOnOrBefore(series, anchor);
    if (!point) return null;
    return computeCagrOrAbsolute(point.nav, latest.nav, point.date, latest.date);
  };

  return {
    return1M: lookbackMonths(1),
    return3M: lookbackMonths(3),
    return6M: lookbackMonths(6),
    return1Y: lookbackMonths(12),
    return3Y: lookbackMonths(36),
    return5Y: lookbackMonths(60),
    return10Y: lookbackMonths(120),
    returnInception: computeCagrOrAbsolute(first.nav, latest.nav, first.date, latest.date),
    startDate: first.date,
    endDate: latest.date,
    latestNav: latest.nav,
  };
}

export function calculatePointToPointReturn(
  series: NavPoint[],
  startIso: string,
  endIso: string,
): { startNav: NavPoint; endNav: NavPoint; absolutePct: number; cagrPct: number; days: number } | null {
  const startNav = findNavOnOrAfter(series, startIso);
  const endNav = findNavOnOrBefore(series, endIso);
  if (!startNav || !endNav || endNav.date <= startNav.date) return null;
  const days = diffDaysIso(startNav.date, endNav.date);
  const absolutePct = ((endNav.nav - startNav.nav) / startNav.nav) * 100;
  const cagrPct = (Math.pow(endNav.nav / startNav.nav, 365.25 / days) - 1) * 100;
  return { startNav, endNav, absolutePct, cagrPct, days };
}

export function calculateRollingReturns(
  series: NavPoint[],
  windowYears: number,
  stepDays = 7,
): RollingReturnsResult {
  const observations: RollingReturnObservation[] = [];
  if (series.length < 2) {
    return emptyRollingResult(windowYears);
  }

  const months = Math.round(windowYears * 12);
  let lastPickedTime = 0;

  for (let i = 0; i < series.length; i++) {
    const endPoint = series[i];
    const endTime = Date.parse(`${endPoint.date}T00:00:00Z`);
    if (lastPickedTime !== 0 && (endTime - lastPickedTime) / (1000 * 60 * 60 * 24) < stepDays) {
      continue;
    }

    const startTarget = addMonthsIso(endPoint.date, -months);
    const startPoint = findNavOnOrBefore(series, startTarget);
    if (!startPoint) continue;

    const days = diffDaysIso(startPoint.date, endPoint.date);
    if (days < windowYears * 365 * 0.96) continue;

    const yearsActual = days / 365.25;
    const cagrPct = (Math.pow(endPoint.nav / startPoint.nav, 1 / yearsActual) - 1) * 100;
    if (Number.isFinite(cagrPct)) {
      observations.push({
        startDate: startPoint.date,
        endDate: endPoint.date,
        cagrPct,
      });
      lastPickedTime = endTime;
    }
  }

  if (observations.length === 0) {
    return emptyRollingResult(windowYears);
  }

  const values = observations.map((o) => o.cagrPct).sort((a, b) => a - b);
  const n = values.length;
  const meanPct = values.reduce((s, v) => s + v, 0) / n;
  const medianPct = n % 2 === 0 ? (values[n / 2 - 1] + values[n / 2]) / 2 : values[(n - 1) / 2];
  const variance = values.reduce((s, v) => s + Math.pow(v - meanPct, 2), 0) / n;
  const stdDevPct = Math.sqrt(variance);

  const buckets: Array<{ label: string; min: number; max: number }> = [
    { label: '< 0%', min: -Infinity, max: 0 },
    { label: '0–8%', min: 0, max: 8 },
    { label: '8–12%', min: 8, max: 12 },
    { label: '12–15%', min: 12, max: 15 },
    { label: '15–20%', min: 15, max: 20 },
    { label: '> 20%', min: 20, max: Infinity },
  ];

  const histogram: RollingHistogramBucket[] = buckets.map((b) => {
    const count = values.filter((v) => v >= b.min && v < b.max).length;
    return {
      label: b.label,
      minPct: b.min,
      maxPct: b.max,
      count,
      sharePct: (count / n) * 100,
    };
  });

  return {
    windowYears,
    totalObservations: n,
    minPct: values[0],
    maxPct: values[n - 1],
    meanPct,
    medianPct,
    stdDevPct,
    negativePct: (values.filter((v) => v < 0).length / n) * 100,
    above8Pct: (values.filter((v) => v >= 8).length / n) * 100,
    above12Pct: (values.filter((v) => v >= 12).length / n) * 100,
    above15Pct: (values.filter((v) => v >= 15).length / n) * 100,
    observations,
    histogram,
  };
}

function emptyRollingResult(windowYears: number): RollingReturnsResult {
  return {
    windowYears,
    totalObservations: 0,
    minPct: 0,
    maxPct: 0,
    meanPct: 0,
    medianPct: 0,
    stdDevPct: 0,
    negativePct: 0,
    above8Pct: 0,
    above12Pct: 0,
    above15Pct: 0,
    observations: [],
    histogram: [],
  };
}

export interface HistoricalSipBacktestResult {
  totalInvested: number;
  currentValue: number;
  totalUnits: number;
  latestNav: number;
  xirrPct: number | null;
  absoluteReturnPct: number;
  timeline: Array<{
    date: string;
    invested: number;
    marketValue: number;
    nav: number;
  }>;
}

export function backtestHistoricalSip(
  series: NavPoint[],
  startIso: string,
  endIso: string,
  monthlyAmount: number,
  annualStepUpPct = 0,
): HistoricalSipBacktestResult {
  if (series.length === 0 || monthlyAmount <= 0) {
    return {
      totalInvested: 0,
      currentValue: 0,
      totalUnits: 0,
      latestNav: 0,
      xirrPct: null,
      absoluteReturnPct: 0,
      timeline: [],
    };
  }

  const effectiveStart = startIso < series[0].date ? series[0].date : startIso;
  const effectiveEnd = endIso > series[series.length - 1].date ? series[series.length - 1].date : endIso;

  let monthIdx = 0;
  let totalInvested = 0;
  let totalUnits = 0;
  const cashflows: XirrCashflow[] = [];
  const timeline: HistoricalSipBacktestResult['timeline'] = [];

  while (true) {
    const installDate = addMonthsIso(effectiveStart, monthIdx);
    if (installDate > effectiveEnd) break;

    const navPt = findNavOnOrAfter(series, installDate);
    if (!navPt || navPt.date > effectiveEnd) break;

    const completedYears = Math.floor(monthIdx / 12);
    const installmentAmount = monthlyAmount * Math.pow(1 + annualStepUpPct / 100, completedYears);

    totalUnits += installmentAmount / navPt.nav;
    totalInvested += installmentAmount;
    cashflows.push({ date: navPt.date, amount: -installmentAmount });
    timeline.push({
      date: navPt.date,
      invested: totalInvested,
      marketValue: totalUnits * navPt.nav,
      nav: navPt.nav,
    });

    monthIdx++;
  }

  const closingPoint = findNavOnOrBefore(series, effectiveEnd) ?? series[series.length - 1];
  const currentValue = totalUnits * closingPoint.nav;
  if (totalInvested > 0) {
    cashflows.push({ date: closingPoint.date, amount: currentValue });
  }
  const xirr = calculateXirr(cashflows);

  return {
    totalInvested,
    currentValue,
    totalUnits,
    latestNav: closingPoint.nav,
    xirrPct: xirr.xirrPct,
    absoluteReturnPct: totalInvested > 0 ? ((currentValue - totalInvested) / totalInvested) * 100 : 0,
    timeline,
  };
}

export interface HistoricalLumpsumBacktestResult {
  initialInvestment: number;
  currentValue: number;
  unitsAllotted: number;
  entryDate: string;
  entryNav: number;
  exitDate: string;
  exitNav: number;
  absoluteReturnPct: number;
  cagrPct: number | null;
  xirrPct: number | null;
  days: number;
  maxDrawdownPct: number;
  timeline: Array<{
    date: string;
    invested: number;
    marketValue: number;
    nav: number;
  }>;
}

export function backtestHistoricalLumpsum(
  series: NavPoint[],
  startIso: string,
  endIso: string,
  investmentAmount: number,
): HistoricalLumpsumBacktestResult {
  const startNav = findNavOnOrAfter(series, startIso);
  const endNav = findNavOnOrBefore(series, endIso);

  if (
    series.length === 0 ||
    !Number.isFinite(investmentAmount) ||
    investmentAmount <= 0 ||
    !startNav ||
    !endNav ||
    endNav.date <= startNav.date
  ) {
    return {
      initialInvestment: Math.max(0, Number.isFinite(investmentAmount) ? investmentAmount : 0),
      currentValue: 0,
      unitsAllotted: 0,
      entryDate: '',
      entryNav: 0,
      exitDate: '',
      exitNav: 0,
      absoluteReturnPct: 0,
      cagrPct: null,
      xirrPct: null,
      days: 0,
      maxDrawdownPct: 0,
      timeline: [],
    };
  }

  const unitsAllotted = investmentAmount / startNav.nav;
  const currentValue = unitsAllotted * endNav.nav;
  const absoluteReturnPct = ((currentValue - investmentAmount) / investmentAmount) * 100;
  const days = diffDaysIso(startNav.date, endNav.date);
  const cagrPct =
    days >= 365 ? (Math.pow(endNav.nav / startNav.nav, 365.25 / days) - 1) * 100 : null;

  const xirr = calculateXirr([
    { date: startNav.date, amount: -investmentAmount },
    { date: endNav.date, amount: currentValue },
  ]);

  let peakNav = startNav.nav;
  let maxDrawdownPct = 0;
  const timeline: HistoricalLumpsumBacktestResult['timeline'] = [];
  for (const pt of series) {
    if (pt.date < startNav.date) continue;
    if (pt.date > endNav.date) break;
    if (pt.nav > peakNav) peakNav = pt.nav;
    const ddPct = ((pt.nav - peakNav) / peakNav) * 100;
    if (ddPct < maxDrawdownPct) maxDrawdownPct = ddPct;
    timeline.push({
      date: pt.date,
      invested: investmentAmount,
      marketValue: unitsAllotted * pt.nav,
      nav: pt.nav,
    });
  }

  return {
    initialInvestment: investmentAmount,
    currentValue,
    unitsAllotted,
    entryDate: startNav.date,
    entryNav: startNav.nav,
    exitDate: endNav.date,
    exitNav: endNav.nav,
    absoluteReturnPct,
    cagrPct,
    xirrPct: xirr.xirrPct,
    days,
    maxDrawdownPct,
    timeline,
  };
}

export interface HistoricalSwpBacktestResult {
  initialInvestment: number;
  totalWithdrawn: number;
  closingValue: number;
  remainingUnits: number;
  xirrPct: number | null;
  depletedDate: string | null;
  timeline: Array<{
    date: string;
    portfolioValue: number;
    cumulativeWithdrawn: number;
  }>;
}

export function backtestHistoricalSwp(
  series: NavPoint[],
  startIso: string,
  endIso: string,
  initialInvestment: number,
  monthlyWithdrawal: number,
  annualStepUpPct = 0,
): HistoricalSwpBacktestResult {
  const startNav = findNavOnOrAfter(series, startIso);
  const endNav = findNavOnOrBefore(series, endIso);
  if (!startNav || !endNav || endNav.date <= startNav.date || initialInvestment <= 0) {
    return {
      initialInvestment,
      totalWithdrawn: 0,
      closingValue: 0,
      remainingUnits: 0,
      xirrPct: null,
      depletedDate: null,
      timeline: [],
    };
  }

  let units = initialInvestment / startNav.nav;
  let totalWithdrawn = 0;
  let depletedDate: string | null = null;
  const cashflows: XirrCashflow[] = [{ date: startNav.date, amount: -initialInvestment }];
  const timeline: HistoricalSwpBacktestResult['timeline'] = [
    { date: startNav.date, portfolioValue: initialInvestment, cumulativeWithdrawn: 0 },
  ];

  let monthIdx = 1;
  while (true) {
    const drawDate = addMonthsIso(startNav.date, monthIdx);
    if (drawDate > endNav.date) break;
    const navPt = findNavOnOrAfter(series, drawDate);
    if (!navPt || navPt.date > endNav.date) break;

    const completedYears = Math.floor((monthIdx - 1) / 12);
    const desiredDraw = monthlyWithdrawal * Math.pow(1 + annualStepUpPct / 100, completedYears);
    const availableValue = units * navPt.nav;
    const actualDraw = Math.min(availableValue, desiredDraw);

    if (actualDraw > 0) {
      units -= actualDraw / navPt.nav;
      totalWithdrawn += actualDraw;
      cashflows.push({ date: navPt.date, amount: actualDraw });
    }
    if (units <= 1e-6 && depletedDate === null) {
      depletedDate = navPt.date;
    }
    timeline.push({
      date: navPt.date,
      portfolioValue: Math.max(0, units * navPt.nav),
      cumulativeWithdrawn: totalWithdrawn,
    });
    monthIdx++;
  }

  const closingValue = Math.max(0, units * endNav.nav);
  if (closingValue > 0) {
    cashflows.push({ date: endNav.date, amount: closingValue });
  }
  const xirr = calculateXirr(cashflows);

  return {
    initialInvestment,
    totalWithdrawn,
    closingValue,
    remainingUnits: Math.max(0, units),
    xirrPct: xirr.xirrPct,
    depletedDate,
    timeline,
  };
}

export interface HistoricalStpBacktestResult {
  initialCorpus: number;
  totalTransferred: number;
  sourceClosingValue: number;
  targetClosingValue: number;
  combinedClosingValue: number;
  combinedXirrPct: number | null;
  timeline: Array<{
    date: string;
    sourceValue: number;
    targetValue: number;
    combinedValue: number;
  }>;
}

export function backtestHistoricalStp(
  sourceSeries: NavPoint[],
  targetSeries: NavPoint[],
  startIso: string,
  endIso: string,
  initialCorpus: number,
  monthlyTransfer: number,
  profitTransferOnly = false,
): HistoricalStpBacktestResult {
  const sStart = findNavOnOrAfter(sourceSeries, startIso);
  const tStart = findNavOnOrAfter(targetSeries, startIso);
  const sEnd = findNavOnOrBefore(sourceSeries, endIso);
  const tEnd = findNavOnOrBefore(targetSeries, endIso);

  if (!sStart || !tStart || !sEnd || !tEnd || initialCorpus <= 0) {
    return {
      initialCorpus,
      totalTransferred: 0,
      sourceClosingValue: 0,
      targetClosingValue: 0,
      combinedClosingValue: 0,
      combinedXirrPct: null,
      timeline: [],
    };
  }

  const anchorStart = sStart.date > tStart.date ? sStart.date : tStart.date;
  const anchorEnd = sEnd.date < tEnd.date ? sEnd.date : tEnd.date;

  const sAnchorNav = findNavOnOrAfter(sourceSeries, anchorStart);
  if (!sAnchorNav) {
    return {
      initialCorpus,
      totalTransferred: 0,
      sourceClosingValue: 0,
      targetClosingValue: 0,
      combinedClosingValue: 0,
      combinedXirrPct: null,
      timeline: [],
    };
  }

  let sourceUnits = initialCorpus / sAnchorNav.nav;
  let targetUnits = 0;
  let totalTransferred = 0;
  const timeline: HistoricalStpBacktestResult['timeline'] = [
    { date: anchorStart, sourceValue: initialCorpus, targetValue: 0, combinedValue: initialCorpus },
  ];

  let monthIdx = 1;
  while (true) {
    const transferDate = addMonthsIso(anchorStart, monthIdx);
    if (transferDate > anchorEnd) break;
    const sNav = findNavOnOrBefore(sourceSeries, transferDate);
    const tNav = findNavOnOrBefore(targetSeries, transferDate);
    if (!sNav || !tNav) break;

    const currentSourceVal = sourceUnits * sNav.nav;
    const transferAmount = profitTransferOnly
      ? Math.max(0, currentSourceVal - initialCorpus)
      : Math.min(currentSourceVal, monthlyTransfer);

    if (transferAmount > 0) {
      sourceUnits -= transferAmount / sNav.nav;
      targetUnits += transferAmount / tNav.nav;
      totalTransferred += transferAmount;
    }

    const sourceValAfter = Math.max(0, sourceUnits * sNav.nav);
    const targetValAfter = targetUnits * tNav.nav;
    timeline.push({
      date: transferDate,
      sourceValue: sourceValAfter,
      targetValue: targetValAfter,
      combinedValue: sourceValAfter + targetValAfter,
    });

    monthIdx++;
  }

  const sClose = findNavOnOrBefore(sourceSeries, anchorEnd) ?? sEnd;
  const tClose = findNavOnOrBefore(targetSeries, anchorEnd) ?? tEnd;
  const sourceClosingValue = Math.max(0, sourceUnits * sClose.nav);
  const targetClosingValue = targetUnits * tClose.nav;
  const combinedClosingValue = sourceClosingValue + targetClosingValue;

  const xirr = calculateXirr([
    { date: anchorStart, amount: -initialCorpus },
    { date: anchorEnd, amount: combinedClosingValue },
  ]);

  return {
    initialCorpus,
    totalTransferred,
    sourceClosingValue,
    targetClosingValue,
    combinedClosingValue,
    combinedXirrPct: xirr.xirrPct,
    timeline,
  };
}

/**
 * Computes institutional risk & benchmark-relative metrics from daily NAVs.
 * Uses Indian T-Bill risk-free rate default of 6.5% p.a.
 */
export function calculateRiskMetrics(
  series: NavPoint[],
  benchmarkSeries?: NavPoint[],
  riskFreeAnnualPct = 6.5,
): RiskMetricsResult {
  if (series.length < 3) {
    return {
      annualizedReturnPct: 0,
      annualizedVolatilityPct: 0,
      downsideDeviationPct: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      maxDrawdownPct: 0,
      maxDrawdownPeakDate: '',
      maxDrawdownTroughDate: '',
      recoveryDays: null,
      alphaPct: null,
      beta: null,
      rSquared: null,
      upCapturePct: null,
      downCapturePct: null,
      drawdownSeries: [],
    };
  }

  const dailyReturns: number[] = [];
  for (let i = 1; i < series.length; i++) {
    const prev = series[i - 1].nav;
    const curr = series[i].nav;
    if (prev > 0 && curr > 0) {
      dailyReturns.push((curr - prev) / prev);
    }
  }

  const tradingDaysPerYear = 252;
  const n = dailyReturns.length;
  const meanDaily = dailyReturns.reduce((s, r) => s + r, 0) / n;
  const varianceDaily =
    dailyReturns.reduce((s, r) => s + Math.pow(r - meanDaily, 2), 0) / Math.max(1, n - 1);
  const annualizedVolatilityPct = Math.sqrt(varianceDaily * tradingDaysPerYear) * 100;

  const rfDaily = Math.pow(1 + riskFreeAnnualPct / 100, 1 / tradingDaysPerYear) - 1;
  const downsideSquares = dailyReturns.map((r) => Math.min(0, r - rfDaily)).map((d) => d * d);
  const downsideDeviationPct =
    Math.sqrt((downsideSquares.reduce((s, v) => s + v, 0) / Math.max(1, n - 1)) * tradingDaysPerYear) *
    100;

  const totalDays = Math.max(1, diffDaysIso(series[0].date, series[series.length - 1].date));
  const annualizedReturnPct =
    (Math.pow(series[series.length - 1].nav / series[0].nav, 365.25 / totalDays) - 1) * 100;

  const sharpeRatio =
    annualizedVolatilityPct > 0
      ? (annualizedReturnPct - riskFreeAnnualPct) / annualizedVolatilityPct
      : 0;
  const sortinoRatio =
    downsideDeviationPct > 0
      ? (annualizedReturnPct - riskFreeAnnualPct) / downsideDeviationPct
      : 0;

  // Max Drawdown & Recovery
  let peakNav = series[0].nav;
  let peakDate = series[0].date;
  let maxDrawdownPct = 0;
  let maxDrawdownPeakDate = series[0].date;
  let maxDrawdownTroughDate = series[0].date;
  let recoveryDays: number | null = null;
  let inMaxTrough = false;
  const drawdownSeries: Array<{ date: string; drawdownPct: number }> = [];

  for (const pt of series) {
    if (pt.nav >= peakNav) {
      if (inMaxTrough && recoveryDays === null) {
        recoveryDays = diffDaysIso(maxDrawdownTroughDate, pt.date);
        inMaxTrough = false;
      }
      peakNav = pt.nav;
      peakDate = pt.date;
    }
    const ddPct = ((pt.nav - peakNav) / peakNav) * 100;
    drawdownSeries.push({ date: pt.date, drawdownPct: ddPct });
    if (ddPct < maxDrawdownPct) {
      maxDrawdownPct = ddPct;
      maxDrawdownPeakDate = peakDate;
      maxDrawdownTroughDate = pt.date;
      recoveryDays = null;
      inMaxTrough = true;
    }
  }

  let alphaPct: number | null = null;
  let beta: number | null = null;
  let rSquared: number | null = null;
  let upCapturePct: number | null = null;
  let downCapturePct: number | null = null;

  if (benchmarkSeries && benchmarkSeries.length > 30) {
    const benchMap = new Map<string, number>();
    for (let i = 1; i < benchmarkSeries.length; i++) {
      const prev = benchmarkSeries[i - 1];
      const curr = benchmarkSeries[i];
      if (prev.nav > 0 && curr.nav > 0) {
        benchMap.set(curr.date, (curr.nav - prev.nav) / prev.nav);
      }
    }

    const pairedFund: number[] = [];
    const pairedBench: number[] = [];
    for (let i = 1; i < series.length; i++) {
      const benchRet = benchMap.get(series[i].date);
      if (benchRet !== undefined && series[i - 1].nav > 0) {
        pairedFund.push((series[i].nav - series[i - 1].nav) / series[i - 1].nav);
        pairedBench.push(benchRet);
      }
    }

    if (pairedFund.length >= 30) {
      const m = pairedFund.length;
      const meanF = pairedFund.reduce((s, v) => s + v, 0) / m;
      const meanB = pairedBench.reduce((s, v) => s + v, 0) / m;

      let cov = 0;
      let varB = 0;
      let varF = 0;
      for (let i = 0; i < m; i++) {
        const df = pairedFund[i] - meanF;
        const db = pairedBench[i] - meanB;
        cov += df * db;
        varB += db * db;
        varF += df * df;
      }

      if (varB > 0 && varF > 0) {
        beta = cov / varB;
        const corr = cov / Math.sqrt(varB * varF);
        rSquared = corr * corr;

        const annBenchPct = meanB * tradingDaysPerYear * 100;
        const annFundPct = meanF * tradingDaysPerYear * 100;
        alphaPct = annFundPct - (riskFreeAnnualPct + beta * (annBenchPct - riskFreeAnnualPct));
      }

      // Monthly-like Capture Ratios via overlapping 21-trading-day blocks
      const upFund: number[] = [];
      const upBench: number[] = [];
      const downFund: number[] = [];
      const downBench: number[] = [];

      for (let i = 0; i + 21 <= m; i += 21) {
        let compF = 1;
        let compB = 1;
        for (let k = i; k < i + 21; k++) {
          compF *= 1 + pairedFund[k];
          compB *= 1 + pairedBench[k];
        }
        const fMo = compF - 1;
        const bMo = compB - 1;
        if (bMo > 0) {
          upFund.push(fMo);
          upBench.push(bMo);
        } else if (bMo < 0) {
          downFund.push(fMo);
          downBench.push(bMo);
        }
      }

      if (upBench.length > 0) {
        const avgUpB = upBench.reduce((s, v) => s + v, 0) / upBench.length;
        const avgUpF = upFund.reduce((s, v) => s + v, 0) / upFund.length;
        upCapturePct = avgUpB !== 0 ? (avgUpF / avgUpB) * 100 : null;
      }
      if (downBench.length > 0) {
        const avgDownB = downBench.reduce((s, v) => s + v, 0) / downBench.length;
        const avgDownF = downFund.reduce((s, v) => s + v, 0) / downFund.length;
        downCapturePct = avgDownB !== 0 ? (avgDownF / avgDownB) * 100 : null;
      }
    }
  }

  return {
    annualizedReturnPct,
    annualizedVolatilityPct,
    downsideDeviationPct,
    sharpeRatio,
    sortinoRatio,
    maxDrawdownPct,
    maxDrawdownPeakDate,
    maxDrawdownTroughDate,
    recoveryDays,
    alphaPct,
    beta,
    rSquared,
    upCapturePct,
    downCapturePct,
    drawdownSeries,
  };
}

export function calculateReturnCorrelationMatrix(
  funds: Array<{ schemeCode: number; schemeName: string; series: NavPoint[] }>,
): CorrelationMatrixResult {
  const n = funds.length;
  const matrix: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );

  if (n < 2) {
    return {
      schemeCodes: funds.map((f) => f.schemeCode),
      schemeNames: funds.map((f) => f.schemeName),
      matrix,
      overlappingDays: 0,
    };
  }

  const returnMaps = funds.map((f) => {
    const map = new Map<string, number>();
    for (let i = 1; i < f.series.length; i++) {
      const prev = f.series[i - 1].nav;
      const curr = f.series[i].nav;
      if (prev > 0 && curr > 0) {
        map.set(f.series[i].date, Math.log(curr / prev));
      }
    }
    return map;
  });

  let minOverlap = Infinity;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const pairsA: number[] = [];
      const pairsB: number[] = [];
      for (const [date, retA] of returnMaps[i].entries()) {
        const retB = returnMaps[j].get(date);
        if (retB !== undefined) {
          pairsA.push(retA);
          pairsB.push(retB);
        }
      }

      minOverlap = Math.min(minOverlap, pairsA.length);
      let corr = 0;
      if (pairsA.length >= 15) {
        const meanA = pairsA.reduce((s, v) => s + v, 0) / pairsA.length;
        const meanB = pairsB.reduce((s, v) => s + v, 0) / pairsB.length;
        let num = 0;
        let denA = 0;
        let denB = 0;
        for (let k = 0; k < pairsA.length; k++) {
          const da = pairsA[k] - meanA;
          const db = pairsB[k] - meanB;
          num += da * db;
          denA += da * da;
          denB += db * db;
        }
        const denom = Math.sqrt(denA * denB);
        corr = denom > 0 ? Math.max(-1, Math.min(1, num / denom)) : 0;
      }
      matrix[i][j] = corr;
      matrix[j][i] = corr;
    }
  }

  return {
    schemeCodes: funds.map((f) => f.schemeCode),
    schemeNames: funds.map((f) => f.schemeName),
    matrix,
    overlappingDays: minOverlap === Infinity ? 0 : minOverlap,
  };
}
