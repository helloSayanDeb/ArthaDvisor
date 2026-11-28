import { read as xlsxRead, utils as xlsxUtils } from 'xlsx';
import { addMonthsIso, diffDaysIso } from '@/lib/formatters';
import { calculateXirr } from '@/lib/finance/calculators';
import {
  calculateRollingReturns,
  calculateRiskMetrics,
  calculateTrailingReturns,
  findNavOnOrAfter,
  findNavOnOrBefore,
} from '@/lib/finance/quant';
import type { XirrCashflow } from '@/types/finance';
import type { NavPoint } from '@/types/mf';

type NavPt = NavPoint;
type Cashflow = XirrCashflow;

export interface CalendarYearReturnRow {
  year: number;
  startDate: string;
  endDate: string;
  startNav: number;
  endNav: number;
  returnPct: number;
}

export interface QuarterlyReturnRow {
  year: number;
  q1: number | null;
  q2: number | null;
  q3: number | null;
  q4: number | null;
  annual: number | null;
}

export interface MonthlyReturnRow {
  year: number;
  months: Array<number | null>; // 12 entries: Jan..Dec
  annual: number | null;
}

export interface NavChangeAnd52WStats {
  latestNav: number;
  latestDate: string;
  high52w: number;
  high52wDate: string;
  low52w: number;
  low52wDate: string;
  pctFrom52wHigh: number;
  pctAbove52wLow: number;
  change1D: { inr: number; pct: number } | null;
  change1W: { inr: number; pct: number } | null;
  change1M: { inr: number; pct: number } | null;
  change3M: { inr: number; pct: number } | null;
  change6M: { inr: number; pct: number } | null;
  change1Y: { inr: number; pct: number } | null;
}

function periodReturnBetween(series: NavPt[], startIso: string, endIso: string): number | null {
  const s = findNavOnOrBefore(series, startIso);
  const e = findNavOnOrBefore(series, endIso);
  if (!s || !e || s.nav <= 0 || e.date <= s.date) return null;
  return ((e.nav - s.nav) / s.nav) * 100;
}

export function calculatePeriodicReturns(series: NavPt[]): {
  annual: CalendarYearReturnRow[];
  quarterly: QuarterlyReturnRow[];
  monthly: MonthlyReturnRow[];
} {
  if (series.length < 2) {
    return { annual: [], quarterly: [], monthly: [] };
  }

  const firstYear = Number.parseInt(series[0].date.slice(0, 4), 10);
  const lastYear = Number.parseInt(series[series.length - 1].date.slice(0, 4), 10);

  const annual: CalendarYearReturnRow[] = [];
  const quarterly: QuarterlyReturnRow[] = [];
  const monthly: MonthlyReturnRow[] = [];

  for (let year = firstYear; year <= lastYear; year++) {
    const prevYearEndIso = `${year - 1}-12-31`;
    const yearStartAnchor =
      findNavOnOrBefore(series, prevYearEndIso) ??
      series.find((p) => p.date.startsWith(`${year}-`));
    const yearLast = findNavOnOrBefore(series, `${year}-12-31`);

    let annualRet: number | null = null;
    if (
      yearStartAnchor &&
      yearLast &&
      yearLast.date.startsWith(`${year}-`) &&
      yearLast.date > yearStartAnchor.date &&
      yearStartAnchor.nav > 0
    ) {
      annualRet = ((yearLast.nav - yearStartAnchor.nav) / yearStartAnchor.nav) * 100;
      annual.push({
        year,
        startDate: yearStartAnchor.date,
        endDate: yearLast.date,
        startNav: yearStartAnchor.nav,
        endNav: yearLast.nav,
        returnPct: annualRet,
      });
    }

    // Quarterly
    const qEnds = [
      [`${year - 1}-12-31`, `${year}-03-31`],
      [`${year}-03-31`, `${year}-06-30`],
      [`${year}-06-30`, `${year}-09-30`],
      [`${year}-09-30`, `${year}-12-31`],
    ];
    const [q1, q2, q3, q4] = qEnds.map(([a, b]) => {
      const endPt = findNavOnOrBefore(series, b);
      if (!endPt || !endPt.date.startsWith(`${year}-`)) return null;
      return periodReturnBetween(series, a, b);
    });
    quarterly.push({ year, q1, q2, q3, q4, annual: annualRet });

    // Monthly
    const months: Array<number | null> = [];
    for (let m = 1; m <= 12; m++) {
      const mStr = String(m).padStart(2, '0');
      const prevM = m === 1 ? `${year - 1}-12-31` : `${year}-${String(m - 1).padStart(2, '0')}-31`;
      const curMEnd = `${year}-${mStr}-31`;
      const endPt = findNavOnOrBefore(series, curMEnd);
      if (!endPt || !endPt.date.startsWith(`${year}-${mStr}`)) {
        months.push(null);
      } else {
        months.push(periodReturnBetween(series, prevM, curMEnd));
      }
    }
    monthly.push({ year, months, annual: annualRet });
  }

  return {
    annual: annual.reverse(),
    quarterly: quarterly.reverse(),
    monthly: monthly.reverse(),
  };
}

export function calculateNavChangeAnd52W(series: NavPt[]): NavChangeAnd52WStats | null {
  if (series.length === 0) return null;
  const latest = series[series.length - 1];
  const latestDate = latest.date;

  const yearAgoDate = addMonthsIso(latestDate, -12);
  const last52W = series.filter((p) => p.date >= yearAgoDate);
  const windowPts = last52W.length > 0 ? last52W : [latest];

  let highPt = windowPts[0];
  let lowPt = windowPts[0];
  for (const pt of windowPts) {
    if (pt.nav > highPt.nav) highPt = pt;
    if (pt.nav < lowPt.nav) lowPt = pt;
  }

  const diffFromDate = (ref: NavPt | null) => {
    if (!ref || ref.nav <= 0 || ref.date >= latestDate) return null;
    const inr = latest.nav - ref.nav;
    const pct = (inr / ref.nav) * 100;
    return { inr, pct };
  };

  const prevPt = series.length >= 2 ? series[series.length - 2] : null;
  const w1Date = new Date(`${latestDate}T00:00:00Z`);
  w1Date.setUTCDate(w1Date.getUTCDate() - 7);

  return {
    latestNav: latest.nav,
    latestDate,
    high52w: highPt.nav,
    high52wDate: highPt.date,
    low52w: lowPt.nav,
    low52wDate: lowPt.date,
    pctFrom52wHigh: highPt.nav > 0 ? ((latest.nav - highPt.nav) / highPt.nav) * 100 : 0,
    pctAbove52wLow: lowPt.nav > 0 ? ((latest.nav - lowPt.nav) / lowPt.nav) * 100 : 0,
    change1D: diffFromDate(prevPt),
    change1W: diffFromDate(findNavOnOrBefore(series, w1Date.toISOString().slice(0, 10))),
    change1M: diffFromDate(findNavOnOrBefore(series, addMonthsIso(latestDate, -1))),
    change3M: diffFromDate(findNavOnOrBefore(series, addMonthsIso(latestDate, -3))),
    change6M: diffFromDate(findNavOnOrBefore(series, addMonthsIso(latestDate, -6))),
    change1Y: diffFromDate(findNavOnOrBefore(series, yearAgoDate)),
  };
}

export interface ConsistencySummary {
  score: number; // 0-100
  return1Y: number | null;
  return3Y: number | null;
  return5Y: number | null;
  rolling3YMedianPct: number | null;
  pctPositive3YWindows: number | null;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
}

export function calculateConsistencyScore(series: NavPt[]): ConsistencySummary {
  const tr = calculateTrailingReturns(series);
  const risk = calculateRiskMetrics(series);
  const roll3 = calculateRollingReturns(series, 3);

  const hasRoll3 = roll3.totalObservations > 0;
  const pctPos = hasRoll3 ? Math.max(0, 100 - roll3.negativePct) : 50;
  const median3 = hasRoll3 ? roll3.medianPct : (tr.return3Y ?? tr.return1Y ?? 0);

  // Composite deterministic score combining multi-horizon performance, consistency, and risk-adjusted efficiency
  const cagrComponent = Math.min(35, Math.max(0, (median3 / 18) * 35));
  const posComponent = (pctPos / 100) * 30;
  const sharpeComponent = Math.min(20, Math.max(0, (risk.sharpeRatio / 1.5) * 20));
  const ddPenalty = Math.min(15, Math.max(0, (Math.abs(risk.maxDrawdownPct) / 40) * 15));
  const score = Math.round(Math.max(0, Math.min(100, cagrComponent + posComponent + sharpeComponent + (15 - ddPenalty))));

  return {
    score,
    return1Y: tr.return1Y,
    return3Y: tr.return3Y,
    return5Y: tr.return5Y,
    rolling3YMedianPct: hasRoll3 ? roll3.medianPct : null,
    pctPositive3YWindows: hasRoll3 ? 100 - roll3.negativePct : null,
    sharpeRatio: risk.sharpeRatio,
    sortinoRatio: risk.sortinoRatio,
    maxDrawdownPct: risk.maxDrawdownPct,
  };
}

export interface StepUpStpBacktestResult {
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

export function backtestHistoricalStepUpStp(
  sourceSeries: NavPt[],
  targetSeries: NavPt[],
  startIso: string,
  endIso: string,
  initialCorpus: number,
  initialMonthlyTransfer: number,
  annualStepUpPct = 10,
): StepUpStpBacktestResult {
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
  if (!sAnchorNav || anchorEnd <= anchorStart) {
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
  const timeline: StepUpStpBacktestResult['timeline'] = [
    { date: anchorStart, sourceValue: initialCorpus, targetValue: 0, combinedValue: initialCorpus },
  ];

  let monthIdx = 1;
  while (true) {
    const transferDate = addMonthsIso(anchorStart, monthIdx);
    if (transferDate > anchorEnd) break;
    const sNav = findNavOnOrBefore(sourceSeries, transferDate);
    const tNav = findNavOnOrBefore(targetSeries, transferDate);
    if (!sNav || !tNav) break;

    const yearIdx = Math.floor((monthIdx - 1) / 12);
    const desired = initialMonthlyTransfer * Math.pow(1 + annualStepUpPct / 100, yearIdx);
    const available = sourceUnits * sNav.nav;
    const transferAmt = Math.min(available, desired);

    if (transferAmt > 0) {
      sourceUnits -= transferAmt / sNav.nav;
      targetUnits += transferAmt / tNav.nav;
      totalTransferred += transferAmt;
    }

    const sAfter = Math.max(0, sourceUnits * sNav.nav);
    const tAfter = targetUnits * tNav.nav;
    timeline.push({
      date: transferDate,
      sourceValue: sAfter,
      targetValue: tAfter,
      combinedValue: sAfter + tAfter,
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

export interface MultiSchemeSwpInputItem {
  label: string;
  weightPct: number;
  series: NavPt[];
}

export interface MultiSchemeSwpResult {
  initialInvestment: number;
  totalWithdrawn: number;
  closingValue: number;
  xirrPct: number | null;
  schemeResults: Array<{
    label: string;
    initialAllocated: number;
    withdrawn: number;
    closingValue: number;
  }>;
  timeline: Array<{
    date: string;
    totalValue: number;
    cumulativeWithdrawn: number;
  }>;
}

export function backtestMultiSchemeSwp(
  schemes: MultiSchemeSwpInputItem[],
  startIso: string,
  endIso: string,
  totalInvestment: number,
  monthlyTotalSwp: number,
  annualStepUpPct = 0,
): MultiSchemeSwpResult {
  const validSchemes = schemes.filter((s) => s.series.length > 1 && s.weightPct > 0);
  const weightSum = validSchemes.reduce((s, item) => s + item.weightPct, 0);
  if (validSchemes.length === 0 || weightSum <= 0 || totalInvestment <= 0) {
    return {
      initialInvestment: totalInvestment,
      totalWithdrawn: 0,
      closingValue: 0,
      xirrPct: null,
      schemeResults: [],
      timeline: [],
    };
  }

  let anchorStart = startIso;
  let anchorEnd = endIso;
  for (const s of validSchemes) {
    const first = findNavOnOrAfter(s.series, startIso);
    const last = findNavOnOrBefore(s.series, endIso);
    if (!first || !last) {
      return {
        initialInvestment: totalInvestment,
        totalWithdrawn: 0,
        closingValue: 0,
        xirrPct: null,
        schemeResults: [],
        timeline: [],
      };
    }
    if (first.date > anchorStart) anchorStart = first.date;
    if (last.date < anchorEnd) anchorEnd = last.date;
  }

  if (anchorEnd <= anchorStart) {
    return {
      initialInvestment: totalInvestment,
      totalWithdrawn: 0,
      closingValue: 0,
      xirrPct: null,
      schemeResults: [],
      timeline: [],
    };
  }

  const buckets = validSchemes.map((s) => {
    const share = s.weightPct / weightSum;
    const initialAllocated = totalInvestment * share;
    const startNav = findNavOnOrAfter(s.series, anchorStart)!;
    return {
      label: s.label,
      series: s.series,
      share,
      initialAllocated,
      units: initialAllocated / startNav.nav,
      withdrawn: 0,
    };
  });

  const cashflows: Cashflow[] = [{ date: anchorStart, amount: -totalInvestment }];
  const timeline: MultiSchemeSwpResult['timeline'] = [
    { date: anchorStart, totalValue: totalInvestment, cumulativeWithdrawn: 0 },
  ];

  let totalWithdrawn = 0;
  let monthIdx = 1;
  while (true) {
    const drawDate = addMonthsIso(anchorStart, monthIdx);
    if (drawDate > anchorEnd) break;

    const completedYears = Math.floor((monthIdx - 1) / 12);
    const desiredDraw = monthlyTotalSwp * Math.pow(1 + annualStepUpPct / 100, completedYears);

    let monthDrawn = 0;
    let totalValAfter = 0;
    for (const b of buckets) {
      const navPt = findNavOnOrBefore(b.series, drawDate);
      if (!navPt) continue;
      const avail = b.units * navPt.nav;
      const targetSlice = desiredDraw * b.share;
      const actual = Math.min(avail, targetSlice);
      if (actual > 0) {
        b.units -= actual / navPt.nav;
        b.withdrawn += actual;
        monthDrawn += actual;
      }
      totalValAfter += Math.max(0, b.units * navPt.nav);
    }

    if (monthDrawn > 0) {
      totalWithdrawn += monthDrawn;
      cashflows.push({ date: drawDate, amount: monthDrawn });
    }
    timeline.push({
      date: drawDate,
      totalValue: totalValAfter,
      cumulativeWithdrawn: totalWithdrawn,
    });
    monthIdx++;
  }

  const schemeResults = buckets.map((b) => {
    const endPt = findNavOnOrBefore(b.series, anchorEnd)!;
    return {
      label: b.label,
      initialAllocated: Math.round(b.initialAllocated),
      withdrawn: Math.round(b.withdrawn),
      closingValue: Math.round(Math.max(0, b.units * endPt.nav)),
    };
  });

  const closingValue = schemeResults.reduce((s, r) => s + r.closingValue, 0);
  if (closingValue > 0) {
    cashflows.push({ date: anchorEnd, amount: closingValue });
  }
  const xirr = calculateXirr(cashflows);

  return {
    initialInvestment: totalInvestment,
    totalWithdrawn: Math.round(totalWithdrawn),
    closingValue,
    xirrPct: xirr.xirrPct,
    schemeResults,
    timeline,
  };
}

export interface PpfVsElssResult {
  years: number;
  annualContribution: number;
  totalInvested: number;
  ppfRatePct: number;
  elssReturnPct: number;
  ppfMaturityValue: number;
  elssGrossMaturityValue: number;
  elssEstimatedLtcgTax: number;
  elssPostTaxMaturityValue: number;
  elssNetAdvantage: number;
  schedule: Array<{
    year: number;
    invested: number;
    ppfValue: number;
    elssValue: number;
  }>;
}

export function comparePpfVsElss(input: {
  annualInvestment: number;
  years: number;
  ppfRatePct?: number;
  elssReturnPct?: number;
  elssLtcgExemptionInr?: number;
}): PpfVsElssResult {
  const annualContribution = Math.max(500, Math.min(150_000, input.annualInvestment));
  const years = Math.max(3, Math.min(35, Math.round(input.years)));
  const ppfRatePct = input.ppfRatePct ?? 7.1;
  const elssReturnPct = input.elssReturnPct ?? 13.0;
  const exemption = input.elssLtcgExemptionInr ?? 125_000;

  let ppfBal = 0;
  let elssBal = 0;
  let invested = 0;
  const schedule: PpfVsElssResult['schedule'] = [];

  for (let y = 1; y <= years; y++) {
    invested += annualContribution;
    ppfBal = (ppfBal + annualContribution) * (1 + ppfRatePct / 100);
    elssBal = (elssBal + annualContribution) * (1 + elssReturnPct / 100);
    schedule.push({
      year: y,
      invested: Math.round(invested),
      ppfValue: Math.round(ppfBal),
      elssValue: Math.round(elssBal),
    });
  }

  const grossGain = Math.max(0, elssBal - invested);
  const taxableGain = Math.max(0, grossGain - exemption);
  const elssEstimatedLtcgTax = Math.round(taxableGain * 0.125 * 1.04);
  const elssPostTax = Math.round(elssBal - elssEstimatedLtcgTax);

  return {
    years,
    annualContribution,
    totalInvested: Math.round(invested),
    ppfRatePct,
    elssReturnPct,
    ppfMaturityValue: Math.round(ppfBal),
    elssGrossMaturityValue: Math.round(elssBal),
    elssEstimatedLtcgTax,
    elssPostTaxMaturityValue: elssPostTax,
    elssNetAdvantage: Math.round(elssPostTax - ppfBal),
    schedule,
  };
}

export interface LiquidVsSavingsResult {
  corpus: number;
  years: number;
  savingsRatePct: number;
  liquidReturnPct: number;
  slabPct: number;
  savingsGrossValue: number;
  savingsPostTaxValue: number;
  liquidGrossValue: number;
  liquidPostTaxValue: number;
  postTaxGainAdvantage: number;
}

export function compareLiquidVsSavingsBank(input: {
  corpus: number;
  years: number;
  savingsRatePct?: number;
  liquidReturnPct?: number;
  slabPct?: number;
  use80TtaExemption?: boolean;
}): LiquidVsSavingsResult {
  const corpus = Math.max(0, input.corpus);
  const years = Math.max(1, Math.min(20, input.years));
  const savingsRatePct = input.savingsRatePct ?? 3.0;
  const liquidReturnPct = input.liquidReturnPct ?? 7.1;
  const slabPct = input.slabPct ?? 30;
  const effectiveTaxRate = (slabPct / 100) * 1.04;
  const use80Tta = input.use80TtaExemption ?? true;

  let savBal = corpus;
  let savTaxPaid = 0;
  for (let y = 1; y <= years; y++) {
    const interest = savBal * (savingsRatePct / 100);
    const exempt = use80Tta ? Math.min(interest, 10_000) : 0;
    const tax = Math.max(0, interest - exempt) * effectiveTaxRate;
    savTaxPaid += tax;
    savBal = savBal + interest - tax;
  }

  const savGross = corpus * Math.pow(1 + savingsRatePct / 100, years);
  // Liquid MF post-Apr 2023 deferred until redemption at slab rate
  const liqGross = corpus * Math.pow(1 + liquidReturnPct / 100, years);
  const liqGain = Math.max(0, liqGross - corpus);
  const liqPostTax = liqGross - liqGain * effectiveTaxRate;

  return {
    corpus,
    years,
    savingsRatePct,
    liquidReturnPct,
    slabPct,
    savingsGrossValue: Math.round(savGross),
    savingsPostTaxValue: Math.round(savBal),
    liquidGrossValue: Math.round(liqGross),
    liquidPostTaxValue: Math.round(liqPostTax),
    postTaxGainAdvantage: Math.round(liqPostTax - savBal + (savTaxPaid < 0 ? 0 : 0)),
  };
}

export interface DebtDisclosureMetrics {
  schemeName: string;
  instrumentCount: number;
  weightedAvgYtmPct: number | null;
  weightedAvgMaturityYears: number | null;
  creditQualityBreakdown: Array<{ ratingTier: string; weightPct: number }>;
  topHoldings: Array<{ name: string; rating: string; ytmPct: number | null; weightPct: number }>;
}

function classifyRatingTier(raw: string): string {
  const upper = raw.toUpperCase();
  if (/SOV|G-SEC|TREASURY|SDL|GOI/.test(upper)) return 'Sovereign / G-Sec';
  if (/A1\+|P1\+|F1\+|TREPS|CBLO|CASH/.test(upper)) return 'Cash / TREPS / A1+';
  if (/AAA/.test(upper)) return 'AAA';
  if (/AA\+/.test(upper)) return 'AA+';
  if (/\bAA\b|AA-/.test(upper)) return 'AA & AA-';
  if (/\bA\b|\bA\+|BBB|BELOW|UNRATED/.test(upper)) return 'A & Below / Unrated';
  return 'Other / Unclassified';
}

export function parseDebtHoldingsWorkbook(buffer: Buffer | ArrayBuffer): DebtDisclosureMetrics {
  const wb = xlsxRead(buffer, { type: buffer instanceof Buffer ? 'buffer' : 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const matrix = xlsxUtils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });

  let headerIdx = -1;
  let colName = -1;
  let colWeight = -1;
  let colRating = -1;
  let colYtm = -1;
  let colMaturity = -1;

  for (let r = 0; r < Math.min(30, matrix.length); r++) {
    const row = (matrix[r] ?? []).map((c) => String(c ?? '').toLowerCase().trim());
    const nIdx = row.findIndex((c) => c.includes('instrument') || c.includes('name'));
    const wIdx = row.findIndex((c) => c.includes('% to') || c.includes('nav') || c.includes('weight'));
    if (nIdx >= 0 && wIdx >= 0) {
      headerIdx = r;
      colName = nIdx;
      colWeight = wIdx;
      colRating = row.findIndex((c) => c.includes('rating') || c.includes('credit'));
      colYtm = row.findIndex((c) => c.includes('ytm') || c.includes('yield'));
      colMaturity = row.findIndex((c) => c.includes('maturity'));
      break;
    }
  }

  if (headerIdx < 0) {
    return {
      schemeName: 'Uploaded Debt Disclosure',
      instrumentCount: 0,
      weightedAvgYtmPct: null,
      weightedAvgMaturityYears: null,
      creditQualityBreakdown: [],
      topHoldings: [],
    };
  }

  const ratingWeights = new Map<string, number>();
  const topHoldings: DebtDisclosureMetrics['topHoldings'] = [];
  let ytmNum = 0;
  let ytmDen = 0;
  let matNum = 0;
  let matDen = 0;
  let count = 0;
  const nowIso = new Date().toISOString().slice(0, 10);

  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r] ?? [];
    const name = String(row[colName] ?? '').trim();
    const rawW = Number.parseFloat(String(row[colWeight] ?? '').replace(/[,%]/g, ''));
    if (!name || !Number.isFinite(rawW) || rawW <= 0) continue;
    if (/^(total|sub total|grand total)/i.test(name)) continue;

    count++;
    const weightPct = rawW > 0 && rawW < 1.0 && !String(row[colWeight]).includes('%') ? rawW : rawW;
    const rawRating = colRating >= 0 ? String(row[colRating] ?? '').trim() : '';
    const tier = classifyRatingTier(rawRating || name);
    ratingWeights.set(tier, (ratingWeights.get(tier) ?? 0) + weightPct);

    let ytmPct: number | null = null;
    if (colYtm >= 0) {
      const y = Number.parseFloat(String(row[colYtm] ?? '').replace(/[,%]/g, ''));
      if (Number.isFinite(y) && y > 0 && y < 30) {
        ytmPct = y;
        ytmNum += y * weightPct;
        ytmDen += weightPct;
      }
    }

    if (colMaturity >= 0) {
      const rawMat = String(row[colMaturity] ?? '').trim();
      const isoMatch = rawMat.match(/^(\d{4})-(\d{2})-(\d{2})/);
      const yrsNum = Number.parseFloat(rawMat);
      if (isoMatch) {
        const days = Math.max(0, diffDaysIso(nowIso, isoMatch[0]));
        matNum += (days / 365.25) * weightPct;
        matDen += weightPct;
      } else if (Number.isFinite(yrsNum) && yrsNum > 0 && yrsNum < 50) {
        matNum += yrsNum * weightPct;
        matDen += weightPct;
      }
    }

    topHoldings.push({ name, rating: rawRating || tier, ytmPct, weightPct });
  }

  topHoldings.sort((a, b) => b.weightPct - a.weightPct);
  const creditQualityBreakdown = Array.from(ratingWeights.entries())
    .map(([ratingTier, weightPct]) => ({
      ratingTier,
      weightPct: Number(weightPct.toFixed(2)),
    }))
    .sort((a, b) => b.weightPct - a.weightPct);

  return {
    schemeName: wb.SheetNames[0] || 'Debt Scheme Disclosure',
    instrumentCount: count,
    weightedAvgYtmPct: ytmDen > 0 ? Number((ytmNum / ytmDen).toFixed(2)) : null,
    weightedAvgMaturityYears: matDen > 0 ? Number((matNum / matDen).toFixed(2)) : null,
    creditQualityBreakdown,
    topHoldings: topHoldings.slice(0, 15),
  };
}
