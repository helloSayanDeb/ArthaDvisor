import { describe, expect, it } from 'vitest';
import {
  backtestHistoricalLumpsum,
  backtestHistoricalSip,
  backtestHistoricalStp,
  backtestHistoricalSwp,
  calculatePointToPointReturn,
  calculateReturnCorrelationMatrix,
  calculateRiskMetrics,
  calculateRollingReturns,
  calculateTrailingReturns,
  computeCagrOrAbsolute,
  findNavOnOrAfter,
  findNavOnOrBefore,
  normalizeNavSeries,
  parseUpstreamNavDate,
} from '@/lib/finance/quant';
import { diffDaysIso } from '@/lib/formatters';
import type { NavPoint } from '~types/mf';

function addDaysIso(iso: string, days: number): string {
  const dt = new Date(`${iso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function makeCompoundingSeries(
  startIso: string,
  totalDays: number,
  annualRatePct: number,
  startNav = 100,
  stepDays = 1,
): NavPoint[] {
  const pts: NavPoint[] = [];
  for (let d = 0; d <= totalDays; d += stepDays) {
    const date = addDaysIso(startIso, d);
    const nav = startNav * Math.pow(1 + annualRatePct / 100, d / 365.25);
    pts.push({ date, rawDate: date, nav });
  }
  return pts;
}

function makeVolatileSeries(startIso: string, tradingDays: number, amplitude = 0.015): NavPoint[] {
  const pts: NavPoint[] = [];
  let nav = 100;
  for (let i = 0; i < tradingDays; i++) {
    const date = addDaysIso(startIso, i);
    if (i > 0) {
      const dailyRet = 0.00045 + amplitude * Math.sin(i * 0.45);
      nav = nav * (1 + dailyRet);
    }
    pts.push({ date, rawDate: date, nav });
  }
  return pts;
}

describe('NAV parsing and lookup helpers', () => {
  it('parses DD-MM-YYYY dates and rejects invalid strings', () => {
    expect(parseUpstreamNavDate('05-11-2024')).toBe('2024-11-05');
    expect(parseUpstreamNavDate(' 01-01-2025 ')).toBe('2025-01-01');
    expect(parseUpstreamNavDate('2024-11-05')).toBeNull();
    expect(parseUpstreamNavDate('5-11-2024')).toBeNull();
    expect(parseUpstreamNavDate('invalid')).toBeNull();
  });

  it('normalizes descending raw NAVs, filters invalid entries, and deduplicates dates', () => {
    const normalized = normalizeNavSeries([
      { date: '03-01-2024', nav: '105.5' },
      { date: '01-01-2024', nav: '100' },
      { date: '02-01-2024', nav: 0 },
      { date: '02-01-2024', nav: -5 },
      { date: '03-01-2024', nav: 106.0 },
      { date: 'bad-date', nav: '110' },
      { date: '04-01-2024', nav: 'NaN' },
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0].date).toBe('2024-01-01');
    expect(normalized[1].date).toBe('2024-01-03');
    expect(normalized[1].nav).toBe(106);
  });

  it('binary-searches on-or-before and on-or-after dates including holiday snapping', () => {
    const series: NavPoint[] = [
      { date: '2024-01-02', rawDate: '02-01-2024', nav: 100 },
      { date: '2024-01-05', rawDate: '05-01-2024', nav: 103 },
      { date: '2024-01-08', rawDate: '08-01-2024', nav: 106 },
    ];

    expect(findNavOnOrBefore([], '2024-01-05')).toBeNull();
    expect(findNavOnOrAfter([], '2024-01-05')).toBeNull();
    expect(findNavOnOrBefore(series, '2024-01-01')).toBeNull();
    expect(findNavOnOrAfter(series, '2024-01-09')).toBeNull();

    expect(findNavOnOrBefore(series, '2024-01-06')?.date).toBe('2024-01-05');
    expect(findNavOnOrBefore(series, '2024-01-05')?.date).toBe('2024-01-05');
    expect(findNavOnOrAfter(series, '2024-01-06')?.date).toBe('2024-01-08');
    expect(findNavOnOrAfter(series, '2024-01-05')?.date).toBe('2024-01-05');
  });

  it('computes absolute returns for < 365 days and CAGR for >= 365 days', () => {
    expect(computeCagrOrAbsolute(0, 110, '2024-01-01', '2025-01-01')).toBeNull();
    expect(computeCagrOrAbsolute(100, 110, '2024-06-01', '2024-06-01')).toBeNull();

    const shortAbs = computeCagrOrAbsolute(100, 110, '2024-01-01', '2024-07-01');
    expect(shortAbs).toBeCloseTo(10, 6);

    const longCagr = computeCagrOrAbsolute(
      100,
      100 * Math.pow(1.12, 731 / 365.25),
      '2022-01-01',
      '2024-01-02',
    );
    expect(longCagr).toBeCloseTo(12, 4);
  });
});

describe('calculateTrailingReturns and calculatePointToPointReturn', () => {
  it('handles empty, short, and 10Y+ constant-rate series', () => {
    const empty = calculateTrailingReturns([]);
    expect(empty.latestNav).toBe(0);
    expect(empty.return1Y).toBeNull();

    const shortSeries = makeCompoundingSeries('2024-01-01', 120, 12);
    const shortRes = calculateTrailingReturns(shortSeries);
    expect(shortRes.return1M).not.toBeNull();
    expect(shortRes.return1Y).toBeNull();

    const longSeries = makeCompoundingSeries('2013-01-01', 3700, 12, 100, 5);
    const longRes = calculateTrailingReturns(longSeries);
    expect(longRes.return1Y).toBeCloseTo(12, 2);
    expect(longRes.return3Y).toBeCloseTo(12, 2);
    expect(longRes.return5Y).toBeCloseTo(12, 2);
    expect(longRes.return10Y).toBeCloseTo(12, 2);
    expect(longRes.returnInception).toBeCloseTo(12, 2);
  });

  it('calculates point-to-point returns with holiday snapping and rejects invalid ranges', () => {
    const series = makeCompoundingSeries('2022-01-03', 800, 12, 100, 3);
    expect(calculatePointToPointReturn(series, '2024-01-01', '2023-01-01')).toBeNull();

    const p2p = calculatePointToPointReturn(series, '2022-01-01', '2024-01-01');
    expect(p2p).not.toBeNull();
    expect(p2p!.startNav.date >= '2022-01-01').toBe(true);
    expect(p2p!.endNav.date <= '2024-01-01').toBe(true);
    expect(p2p!.cagrPct).toBeCloseTo(12, 2);
    expect(p2p!.days).toBe(diffDaysIso(p2p!.startNav.date, p2p!.endNav.date));
  });
});

describe('calculateRollingReturns', () => {
  it('returns empty summary when history is shorter than rolling window', () => {
    const shortSeries = makeCompoundingSeries('2024-01-01', 200, 12, 100, 7);
    const res = calculateRollingReturns(shortSeries, 3);
    expect(res.totalObservations).toBe(0);
    expect(res.observations).toEqual([]);
  });

  it('produces ~12% mean/median and ~0 stdDev on constant 12% series and valid histogram on volatile series', () => {
    const constantSeries = makeCompoundingSeries('2018-01-01', 2200, 12, 100, 7);
    const constRes = calculateRollingReturns(constantSeries, 3, 7);
    expect(constRes.totalObservations).toBeGreaterThan(50);
    expect(constRes.meanPct).toBeCloseTo(12, 1);
    expect(constRes.medianPct).toBeCloseTo(12, 1);
    expect(constRes.stdDevPct).toBeLessThan(0.1);
    expect(constRes.negativePct).toBe(0);

    const volatileSeries = makeVolatileSeries('2018-01-01', 1600, 0.03);
    const volRes = calculateRollingReturns(volatileSeries, 1, 7);
    const bucketSum = volRes.histogram.reduce((s, b) => s + b.count, 0);
    const shareSum = volRes.histogram.reduce((s, b) => s + b.sharePct, 0);
    expect(bucketSum).toBe(volRes.totalObservations);
    expect(shareSum).toBeCloseTo(100, 4);
  });
});

describe('backtestHistoricalSip', () => {
  it('handles empty/zero guards and out-of-range dates', () => {
    const series = makeCompoundingSeries('2022-01-01', 400, 12);
    expect(backtestHistoricalSip([], '2022-01-01', '2023-01-01', 10_000).totalInvested).toBe(0);
    expect(backtestHistoricalSip(series, '2022-01-01', '2023-01-01', 0).totalInvested).toBe(0);
    expect(backtestHistoricalSip(series, '2025-01-01', '2025-06-01', 10_000).totalInvested).toBe(0);
  });

  it('computes flat SIP units, XIRR ~ 12%, and annual step-up SIP installments', () => {
    const series = makeCompoundingSeries('2020-01-01', 1150, 12);
    const flat = backtestHistoricalSip(series, '2020-01-01', '2022-12-31', 10_000, 0);
    expect(flat.totalInvested).toBe(360_000);
    expect(flat.timeline).toHaveLength(36);
    expect(flat.xirrPct).not.toBeNull();
    expect(flat.xirrPct!).toBeCloseTo(12, 1);

    const stepped = backtestHistoricalSip(series, '2020-01-01', '2022-12-31', 10_000, 10);
    expect(stepped.totalInvested).toBeCloseTo(12 * (10_000 + 11_000 + 12_100), 2);
    expect(stepped.currentValue).toBeGreaterThan(flat.currentValue);
  });
});

describe('backtestHistoricalLumpsum', () => {
  it('returns zeroed result for empty series, non-positive amount, or invalid/reversed dates', () => {
    const series = makeCompoundingSeries('2021-01-01', 800, 12);
    const emptyRes = backtestHistoricalLumpsum([], '2021-01-01', '2023-01-01', 100_000);
    expect(emptyRes.currentValue).toBe(0);
    expect(emptyRes.cagrPct).toBeNull();
    expect(emptyRes.xirrPct).toBeNull();

    const reversed = backtestHistoricalLumpsum(series, '2023-01-01', '2021-01-01', 100_000);
    expect(reversed.unitsAllotted).toBe(0);
    expect(reversed.timeline).toEqual([]);

    const zeroAmt = backtestHistoricalLumpsum(series, '2021-01-01', '2022-01-01', -500);
    expect(zeroAmt.initialInvestment).toBe(0);
    expect(zeroAmt.currentValue).toBe(0);
  });

  it('computes 3Y lumpsum units, CAGR, XIRR, and sets cagrPct to null when < 365 days', () => {
    const series = makeCompoundingSeries('2021-01-04', 1200, 12, 100, 2);
    const threeYr = backtestHistoricalLumpsum(series, '2021-01-03', '2024-01-05', 200_000);
    expect(threeYr.entryDate).toBe('2021-01-04');
    expect(threeYr.unitsAllotted).toBeCloseTo(200_000 / threeYr.entryNav, 6);
    expect(threeYr.cagrPct).toBeCloseTo(12, 2);
    expect(threeYr.xirrPct).toBeCloseTo(12, 2);
    expect(threeYr.absoluteReturnPct).toBeGreaterThan(35);
    expect(threeYr.timeline.length).toBeGreaterThan(300);

    const shortSpan = backtestHistoricalLumpsum(series, '2021-01-04', '2021-09-01', 100_000);
    expect(shortSpan.days).toBeLessThan(365);
    expect(shortSpan.cagrPct).toBeNull();
    expect(shortSpan.xirrPct).not.toBeNull();
  });

  it('records exact maxDrawdownPct during a crash-and-recovery path', () => {
    const crashSeries: NavPoint[] = [
      { date: '2023-01-01', rawDate: '01-01-2023', nav: 100 },
      { date: '2023-04-01', rawDate: '01-04-2023', nav: 150 },
      { date: '2023-08-01', rawDate: '01-08-2023', nav: 90 }, // -40% from 150 peak
      { date: '2024-02-01', rawDate: '01-02-2024', nav: 165 },
    ];
    const res = backtestHistoricalLumpsum(crashSeries, '2023-01-01', '2024-02-01', 100_000);
    expect(res.maxDrawdownPct).toBeCloseTo(-40, 6);
    expect(res.currentValue).toBeCloseTo(165_000, 4);
  });
});

describe('backtestHistoricalSwp', () => {
  it('distinguishes sustainable SWP from stepped-up depletion', () => {
    const series = makeCompoundingSeries('2020-01-01', 1500, 10);
    const sustainable = backtestHistoricalSwp(series, '2020-01-01', '2023-12-31', 1_000_000, 4_000, 0);
    expect(sustainable.depletedDate).toBeNull();
    expect(sustainable.closingValue).toBeGreaterThan(1_000_000);

    const depleting = backtestHistoricalSwp(series, '2020-01-01', '2023-12-31', 300_000, 10_000, 15);
    expect(depleting.depletedDate).not.toBeNull();
    expect(depleting.remainingUnits).toBe(0);
    expect(depleting.closingValue).toBe(0);
  });
});

describe('backtestHistoricalStp', () => {
  it('supports fixed transfers and profit-transfer-only mode (including drawdown pause)', () => {
    const sourceSteady = makeCompoundingSeries('2022-01-01', 400, 8);
    const targetSteady = makeCompoundingSeries('2022-01-01', 400, 14);

    const fixed = backtestHistoricalStp(
      sourceSteady,
      targetSteady,
      '2022-01-01',
      '2023-01-01',
      120_000,
      10_000,
      false,
    );
    expect(fixed.totalTransferred).toBeCloseTo(120_000, 2);
    expect(fixed.targetClosingValue).toBeGreaterThan(0);

    const profitOnly = backtestHistoricalStp(
      sourceSteady,
      targetSteady,
      '2022-01-01',
      '2023-01-01',
      1_000_000,
      0,
      true,
    );
    expect(profitOnly.totalTransferred).toBeGreaterThan(0);
    expect(profitOnly.sourceClosingValue).toBeCloseTo(1_000_000, 2);

    const sourceFalling = makeCompoundingSeries('2022-01-01', 400, -10);
    const profitFall = backtestHistoricalStp(
      sourceFalling,
      targetSteady,
      '2022-01-01',
      '2023-01-01',
      1_000_000,
      0,
      true,
    );
    expect(profitFall.totalTransferred).toBe(0);
    expect(profitFall.targetClosingValue).toBe(0);
  });
});

describe('calculateRiskMetrics and calculateReturnCorrelationMatrix', () => {
  it('returns zeroed metrics for < 3 points and zero ratios for zero-volatility growth', () => {
    const tiny = calculateRiskMetrics(makeCompoundingSeries('2024-01-01', 1, 10));
    expect(tiny.annualizedReturnPct).toBe(0);
    expect(tiny.maxDrawdownPct).toBe(0);

    const smooth = calculateRiskMetrics(makeCompoundingSeries('2023-01-01', 365, 10));
    expect(smooth.maxDrawdownPct).toBe(0);
    expect(smooth.recoveryDays).toBeNull();
  });

  it('computes exact drawdown, recoveryDays, unrecovered null, and benchmark metrics when >= 30 paired days', () => {
    const recovered: NavPoint[] = [
      { date: '2023-01-01', rawDate: '01-01-2023', nav: 100 },
      { date: '2023-01-10', rawDate: '10-01-2023', nav: 120 },
      { date: '2023-01-20', rawDate: '20-01-2023', nav: 90 }, // -25% drawdown
      { date: '2023-01-30', rawDate: '30-01-2023', nav: 125 }, // recovered after 10 days
    ];
    const recRes = calculateRiskMetrics(recovered);
    expect(recRes.maxDrawdownPct).toBeCloseTo(-25, 6);
    expect(recRes.maxDrawdownPeakDate).toBe('2023-01-10');
    expect(recRes.maxDrawdownTroughDate).toBe('2023-01-20');
    expect(recRes.recoveryDays).toBe(10);

    const unrecovered = recovered.slice(0, 3);
    expect(calculateRiskMetrics(unrecovered).recoveryDays).toBeNull();

    const bench = makeVolatileSeries('2023-01-01', 90, 0.01);
    const leveraged: NavPoint[] = [bench[0]];
    for (let i = 1; i < bench.length; i++) {
      const rBench = (bench[i].nav - bench[i - 1].nav) / bench[i - 1].nav;
      leveraged.push({
        date: bench[i].date,
        rawDate: bench[i].rawDate,
        nav: leveraged[i - 1].nav * (1 + 2 * rBench),
      });
    }

    const withBench = calculateRiskMetrics(leveraged, bench);
    expect(withBench.beta).toBeCloseTo(2, 2);
    expect(withBench.rSquared).toBeCloseTo(1, 3);
    expect(withBench.upCapturePct).not.toBeNull();
    expect(withBench.downCapturePct).not.toBeNull();

    const shortBench = bench.slice(0, 20);
    const withoutEnoughBench = calculateRiskMetrics(leveraged, shortBench);
    expect(withoutEnoughBench.beta).toBeNull();
    expect(withoutEnoughBench.alphaPct).toBeNull();
  });

  it('computes pairwise daily log-return correlation matrix (+1 identical, -1 inverse, 0 for <15 overlap)', () => {
    const single = calculateReturnCorrelationMatrix([
      { schemeCode: 1, schemeName: 'Only Fund', series: makeVolatileSeries('2024-01-01', 30) },
    ]);
    expect(single.matrix).toEqual([[1]]);
    expect(single.overlappingDays).toBe(0);

    const base = makeVolatileSeries('2024-01-01', 40, 0.02);
    const inverse: NavPoint[] = [base[0]];
    for (let i = 1; i < base.length; i++) {
      const logRet = Math.log(base[i].nav / base[i - 1].nav);
      inverse.push({
        date: base[i].date,
        rawDate: base[i].rawDate,
        nav: inverse[i - 1].nav * Math.exp(-logRet),
      });
    }
    const shortOverlap = makeVolatileSeries('2024-06-01', 20, 0.02);

    const corr = calculateReturnCorrelationMatrix([
      { schemeCode: 1, schemeName: 'Base', series: base },
      { schemeCode: 2, schemeName: 'Clone', series: base },
      { schemeCode: 3, schemeName: 'Inverse', series: inverse },
      { schemeCode: 4, schemeName: 'Disjoint', series: shortOverlap },
    ]);

    expect(corr.matrix[0][1]).toBeCloseTo(1, 6);
    expect(corr.matrix[0][2]).toBeCloseTo(-1, 6);
    expect(corr.matrix[0][3]).toBe(0);
    expect(corr.overlappingDays).toBe(0);
  });
});
