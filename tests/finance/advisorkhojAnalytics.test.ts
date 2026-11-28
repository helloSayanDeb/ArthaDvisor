import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  backtestHistoricalStepUpStp,
  backtestMultiSchemeSwp,
  calculateConsistencyScore,
  calculateNavChangeAnd52W,
  calculatePeriodicReturns,
  compareLiquidVsSavingsBank,
  comparePpfVsElss,
  parseDebtHoldingsWorkbook,
} from '@/lib/finance/advisorkhojAnalytics';
import type { NavPoint } from '@/types/mf';

function makeDailySeries(startYear: number, years: number, annualPct: number): NavPoint[] {
  const out: NavPoint[] = [];
  const start = new Date(Date.UTC(startYear, 0, 1));
  const days = years * 365;
  const dailyRate = Math.pow(1 + annualPct / 100, 1 / 365) - 1;
  let nav = 100;
  for (let d = 0; d <= days; d++) {
    const dt = new Date(start);
    dt.setUTCDate(start.getUTCDate() + d);
    const iso = dt.toISOString().slice(0, 10);
    const [yyyy, mm, dd] = iso.split('-');
    out.push({ date: iso, rawDate: `${dd}-${mm}-${yyyy}`, nav: Number(nav.toFixed(4)) });
    nav *= 1 + dailyRate;
  }
  return out;
}

describe('advisorkhojAnalytics', () => {
  it('computes annual, quarterly, and monthly returns accurately', () => {
    const series = makeDailySeries(2022, 3, 12);
    const periodic = calculatePeriodicReturns(series);
    expect(periodic.annual.length).toBeGreaterThanOrEqual(2);
    expect(periodic.annual[0].returnPct).toBeCloseTo(12, 0);
    expect(periodic.quarterly.length).toBeGreaterThanOrEqual(2);
    expect(periodic.monthly[0].months.length).toBe(12);
  });

  it('computes 52-week high/low and 1D/1M/1Y NAV change', () => {
    const series = makeDailySeries(2024, 2, 10);
    const stats = calculateNavChangeAnd52W(series);
    expect(stats).not.toBeNull();
    expect(stats!.change1Y?.pct).toBeCloseTo(10, 0);
    expect(stats!.high52w).toBeCloseTo(stats!.latestNav, 2);
    expect(stats!.pctAbove52wLow).toBeGreaterThan(8);
  });

  it('computes consistency score and step-up STP / multi-scheme SWP backtests', () => {
    const eq = makeDailySeries(2020, 4, 15);
    const debt = makeDailySeries(2020, 4, 7);
    const cons = calculateConsistencyScore(eq);
    expect(cons.score).toBeGreaterThan(60);

    const stp = backtestHistoricalStepUpStp(debt, eq, '2021-01-01', '2024-01-01', 1200000, 20000, 10);
    expect(stp.totalTransferred).toBeGreaterThan(700000);
    expect(stp.combinedClosingValue).toBeGreaterThan(1200000);

    const swp = backtestMultiSchemeSwp(
      [
        { label: 'Equity', weightPct: 60, series: eq },
        { label: 'Debt', weightPct: 40, series: debt },
      ],
      '2021-01-01',
      '2024-01-01',
      2000000,
      10000,
      5,
    );
    expect(swp.totalWithdrawn).toBeGreaterThan(300000);
    expect(swp.closingValue).toBeGreaterThan(2000000);
  });

  it('compares PPF vs ELSS and Liquid vs Savings Bank deterministically', () => {
    const ppfElss = comparePpfVsElss({ annualInvestment: 150000, years: 15, elssReturnPct: 13 });
    expect(ppfElss.elssPostTaxMaturityValue).toBeGreaterThan(ppfElss.ppfMaturityValue);

    const liqSav = compareLiquidVsSavingsBank({ corpus: 1000000, years: 3, slabPct: 30 });
    expect(liqSav.liquidPostTaxValue).toBeGreaterThan(liqSav.savingsPostTaxValue);
  });

  it('parses uploaded Debt Fund Excel disclosures for YTM, maturity, and rating breakdown', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['Name of Instrument', 'Rating', '% to NAV', 'YTM (%)', 'Maturity Years'],
      ['7.18% GOI 2033', 'Sovereign', 45.0, 6.95, 7.2],
      ['HDFC Bank NCD', 'CRISIL AAA', 35.0, 7.65, 3.5],
      ['Tata Power NCD', 'ICRA AA+', 15.0, 8.2, 2.0],
      ['TREPS', 'A1+', 5.0, 6.4, 0.01],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Corporate Bond');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const debt = parseDebtHoldingsWorkbook(buf);
    expect(debt.instrumentCount).toBe(4);
    expect(debt.weightedAvgYtmPct).toBeCloseTo(7.35, 1);
    expect(debt.weightedAvgMaturityYears).toBeGreaterThan(4);
    expect(debt.creditQualityBreakdown.some((c) => c.ratingTier === 'Sovereign / G-Sec')).toBe(true);
  });
});
