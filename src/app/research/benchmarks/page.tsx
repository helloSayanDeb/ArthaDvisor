'use client';

import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { PrintDossierButton } from '@/features/reports';
import {
  compareLiquidVsSavingsBank,
  comparePpfVsElss,
} from '@/lib/finance/advisorkhojAnalytics';
import {
  backtestHistoricalLumpsum,
  backtestHistoricalSip,
  backtestHistoricalStp,
  backtestHistoricalSwp,
  calculateRiskMetrics,
  calculateRollingReturns,
  calculateTrailingReturns,
} from '@/lib/finance/quant';
import { formatInr, formatPct } from '@/lib/formatters';
import { useSchemeContext } from '@/lib/schemeContext';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

type BenchmarkView =
  | 'monitor'
  | 'sip-lumpsum'
  | 'rolling'
  | 'swp-stp'
  | 'assets'
  | 'ppf-elss'
  | 'liquid-savings';

// Popular Indian AMFI Index / ETF proxies for live benchmark calculations
const PRESET_BENCHMARKS: MfSchemeSummary[] = [
  { schemeCode: 120716, schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth', planType: 'Direct', optionType: 'Growth' },
  { schemeCode: 119065, schemeName: 'HDFC Index Fund - BSE Sensex Plan - Direct Plan - Growth', planType: 'Direct', optionType: 'Growth' },
  { schemeCode: 118987, schemeName: 'HDFC Nifty 50 Index Fund - Direct Plan - Growth', planType: 'Direct', optionType: 'Growth' },
  { schemeCode: 119788, schemeName: 'SBI Gold Fund - Direct Plan - Growth', planType: 'Direct', optionType: 'Growth' },
  { schemeCode: 119800, schemeName: 'SBI Liquid Fund - Direct Plan - Growth', planType: 'Direct', optionType: 'Growth' },
];

function BenchmarksInner() {
  const searchParams = useSearchParams();
  const initialView = (searchParams.get('view') as BenchmarkView | null) ?? 'monitor';
  const { activeScheme } = useSchemeContext();

  const [view, setView] = useState<BenchmarkView>(initialView);
  const [fund, setFund] = useState<MfSchemeSummary | null>(activeScheme);
  const [benchmarkA, setBenchmarkA] = useState<MfSchemeSummary | null>(PRESET_BENCHMARKS[0]);
  const [benchmarkB, setBenchmarkB] = useState<MfSchemeSummary | null>(PRESET_BENCHMARKS[1]);
  const [startDate, setStartDate] = useState('2021-04-01');
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(10000);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Computed outputs
  const [monitorOut, setMonitorOut] = useState<{
    trailingBenchA: ReturnType<typeof calculateTrailingReturns> | null;
    trailingBenchB: ReturnType<typeof calculateTrailingReturns> | null;
    capture: ReturnType<typeof calculateRiskMetrics> | null;
  } | null>(null);

  const [sipLumpOut, setSipLumpOut] = useState<{
    sip: ReturnType<typeof backtestHistoricalSip>;
    lumpsum: ReturnType<typeof backtestHistoricalLumpsum>;
  } | null>(null);

  const [rollingOut, setRollingOut] = useState<{
    rollA: ReturnType<typeof calculateRollingReturns>;
    rollB: ReturnType<typeof calculateRollingReturns> | null;
    chart: Array<{ label: string; benchA: number; benchB?: number }>;
  } | null>(null);

  const [swpStpOut, setSwpStpOut] = useState<{
    swp: ReturnType<typeof backtestHistoricalSwp>;
    stp: ReturnType<typeof backtestHistoricalStp> | null;
  } | null>(null);

  const [assetChart, setAssetChart] = useState<Array<{ label: string; nifty: number; sensex: number; gold: number; liquid: number }>>([]);

  // PPF vs ELSS inputs
  const [ppfAnnual, setPpfAnnual] = useState(150000);
  const [ppfYears, setPpfYears] = useState(15);
  const [ppfRate, setPpfRate] = useState(7.1);
  const [elssRate, setElssRate] = useState(13.0);

  // Liquid vs Savings inputs
  const [liqCorpus, setLiqCorpus] = useState(1000000);
  const [liqYears, setLiqYears] = useState(3);
  const [savRate, setSavRate] = useState(3.0);
  const [liqRate, setLiqRate] = useState(7.0);
  const [slabPct, setSlabPct] = useState(30);

  const ppfElssResult = useMemo(
    () =>
      comparePpfVsElss({
        annualInvestment: ppfAnnual,
        years: ppfYears,
        ppfRatePct: ppfRate,
        elssReturnPct: elssRate,
      }),
    [ppfAnnual, ppfYears, ppfRate, elssRate],
  );

  const liqSavResult = useMemo(
    () =>
      compareLiquidVsSavingsBank({
        corpus: liqCorpus,
        years: liqYears,
        savingsRatePct: savRate,
        liquidReturnPct: liqRate,
        slabPct,
      }),
    [liqCorpus, liqYears, savRate, liqRate, slabPct],
  );

  async function fetchSeries(code: number): Promise<NavPoint[]> {
    const res = await fetch(`/api/mf/${code}`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for #${code}`);
    const j: MfNavSeriesResponse = await res.json();
    return j.navSeries ?? [];
  }

  async function runBenchmarkAnalysis() {
    if (!benchmarkA) {
      setError('Select Benchmark A first.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      if (view === 'assets') {
        const [nSeries, sSeries, gSeries, lSeries] = await Promise.all([
          fetchSeries(120716),
          fetchSeries(119065),
          fetchSeries(119788),
          fetchSeries(119800),
        ]);
        const filterStart = nSeries.filter((p) => p.date >= startDate && p.date <= endDate);
        const sMap = new Map(sSeries.map((p) => [p.date, p.nav]));
        const gMap = new Map(gSeries.map((p) => [p.date, p.nav]));
        const lMap = new Map(lSeries.map((p) => [p.date, p.nav]));
        const aligned = filterStart.filter(
          (p) => sMap.has(p.date) && gMap.has(p.date) && lMap.has(p.date),
        );
        if (aligned.length > 2) {
          const baseN = aligned[0].nav;
          const baseS = sMap.get(aligned[0].date)!;
          const baseG = gMap.get(aligned[0].date)!;
          const baseL = lMap.get(aligned[0].date)!;
          const step = Math.max(1, Math.floor(aligned.length / 70));
          setAssetChart(
            aligned
              .filter((_, i) => i % step === 0 || i === aligned.length - 1)
              .map((p) => ({
                label: p.date.slice(0, 7),
                nifty: Number(((p.nav / baseN) * 100).toFixed(1)),
                sensex: Number(((sMap.get(p.date)! / baseS) * 100).toFixed(1)),
                gold: Number(((gMap.get(p.date)! / baseG) * 100).toFixed(1)),
                liquid: Number(((lMap.get(p.date)! / baseL) * 100).toFixed(1)),
              })),
          );
        }
        return;
      }

      const sA = await fetchSeries(benchmarkA.schemeCode);
      const sB = benchmarkB ? await fetchSeries(benchmarkB.schemeCode) : null;
      const fSeries = fund ? await fetchSeries(fund.schemeCode) : null;

      if (view === 'monitor') {
        setMonitorOut({
          trailingBenchA: calculateTrailingReturns(sA),
          trailingBenchB: sB ? calculateTrailingReturns(sB) : null,
          capture: fSeries ? calculateRiskMetrics(fSeries, sA) : null,
        });
      } else if (view === 'sip-lumpsum') {
        setSipLumpOut({
          sip: backtestHistoricalSip(sA, startDate, endDate, amount, 0),
          lumpsum: backtestHistoricalLumpsum(sA, startDate, endDate, amount * 12),
        });
      } else if (view === 'rolling') {
        const rA = calculateRollingReturns(sA, 3);
        const rB = sB ? calculateRollingReturns(sB, 3) : null;
        const bMap = new Map((rB?.observations ?? []).map((o) => [o.endDate, o.cagrPct]));
        const step = Math.max(1, Math.floor(rA.observations.length / 70));
        setRollingOut({
          rollA: rA,
          rollB: rB,
          chart: rA.observations
            .filter((_, i) => i % step === 0 || i === rA.observations.length - 1)
            .map((o) => {
              const bVal = bMap.get(o.endDate);
              return {
                label: o.endDate,
                benchA: Number(o.cagrPct.toFixed(2)),
                ...(bVal !== undefined ? { benchB: Number(bVal.toFixed(2)) } : {}),
              };
            }),
        });
      } else if (view === 'swp-stp') {
        setSwpStpOut({
          swp: backtestHistoricalSwp(sA, startDate, endDate, amount * 100, amount, 0),
          stp: fSeries ? backtestHistoricalStp(fSeries, sA, startDate, endDate, amount * 50, amount, false) : null,
        });
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to compute benchmark analysis');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.7) // BENCHMARKS &amp; ADVANCE TOOLS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">
            Benchmarks, Asset Classes, PPF vs ELSS &amp; Liquid vs Savings
          </h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        {[
          { id: 'monitor', label: 'Benchmark Monitor & Capture' },
          { id: 'sip-lumpsum', label: 'Benchmark SIP & Lumpsum' },
          { id: 'rolling', label: 'Multi-Benchmark Rolling Return' },
          { id: 'swp-stp', label: 'Benchmark SWP & STP' },
          { id: 'assets', label: 'Sensex, Nifty, Gold & Debt (Base 100)' },
          { id: 'ppf-elss', label: 'PPF vs ELSS' },
          { id: 'liquid-savings', label: 'Liquid Funds vs Savings Bank' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id as BenchmarkView)}
            className={`artha-chip text-xs ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === 'ppf-elss' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="artha-sheet lg:col-span-4 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Annual 80C Deposit (₹, max ₹1.5L)</span>
              <NumericInput min={500} max={150000} step={5000} value={ppfAnnual} onValueChange={setPpfAnnual} className="artha-input" />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Horizon (Years, min 15 for full PPF)</span>
              <NumericInput min={3} max={35} value={ppfYears} onValueChange={setPpfYears} className="artha-input" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">PPF Rate (%)</span>
                <NumericInput step={0.1} value={ppfRate} onValueChange={setPpfRate} className="artha-input" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">ELSS CAGR (%)</span>
                <NumericInput step={0.5} value={elssRate} onValueChange={setElssRate} className="artha-input" />
              </label>
            </div>
            <div className="artha-tile grid grid-cols-2 gap-3">
              <div>
                <p className="artha-eyebrow text-[10px]">PPF MATURITY (TAX-FREE)</p>
                <p className="artha-num text-lg font-semibold">{formatInr(ppfElssResult.ppfMaturityValue)}</p>
              </div>
              <div>
                <p className="artha-eyebrow text-[10px]">ELSS POST-LTCG</p>
                <p className="artha-num text-lg font-semibold text-[var(--ad-blue)]">
                  {formatInr(ppfElssResult.elssPostTaxMaturityValue)}
                </p>
              </div>
              <div className="col-span-2">
                <p className="artha-eyebrow text-[10px]">NET ELSS ADVANTAGE (AFTER 12.5% LTCG + CESS)</p>
                <p className="artha-num text-lg font-semibold text-[var(--ad-positive)]">
                  {formatInr(ppfElssResult.elssNetAdvantage)}
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-8">
            <BlueprintChartFrame
              title="PPF vs ELSS Wealth Accumulation Trajectory"
              chartType="area"
              csvFilename="arthadvisor-ppf-vs-elss.csv"
              data={ppfElssResult.schedule.map((r) => ({
                label: `Y${r.year}`,
                invested: r.invested,
                ppf: r.ppfValue,
                elss: r.elssValue,
              }))}
              series={[
                { key: 'invested', name: 'Invested', color: 'var(--ad-muted)' },
                { key: 'ppf', name: 'PPF (EEE)', color: 'var(--ad-ink)' },
                { key: 'elss', name: 'ELSS Equity', color: 'var(--ad-blue)' },
              ]}
            />
          </div>
        </div>
      )}

      {view === 'liquid-savings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="artha-sheet lg:col-span-5 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Parking Corpus (₹)</span>
              <NumericInput step={10000} value={liqCorpus} onValueChange={setLiqCorpus} className="artha-input" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">Years</span>
                <NumericInput min={1} max={20} value={liqYears} onValueChange={setLiqYears} className="artha-input" />
              </label>
              <div className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">Tax Slab (%)</span>
                <BlueprintSelect
                  ariaLabel="Tax Slab"
                  value={String(slabPct)}
                  onChange={(v) => setSlabPct(Number(v))}
                  options={[0, 5, 10, 15, 20, 25, 30].map((s) => ({
                    value: String(s),
                    label: `${s}% Slab`,
                  }))}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">Savings Rate (%)</span>
                <NumericInput step={0.25} value={savRate} onValueChange={setSavRate} className="artha-input" />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="artha-eyebrow">Liquid MF Return (%)</span>
                <NumericInput step={0.25} value={liqRate} onValueChange={setLiqRate} className="artha-input" />
              </label>
            </div>
          </div>

          <div className="artha-sheet lg:col-span-7 grid grid-cols-2 gap-4 content-start">
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">SAVINGS BANK POST-TAX</p>
              <p className="artha-num text-2xl font-semibold">{formatInr(liqSavResult.savingsPostTaxValue)}</p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-1">
                Annual interest TDS/80TTA drag included
              </p>
            </div>
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">LIQUID MF POST-TAX</p>
              <p className="artha-num text-2xl font-semibold text-[var(--ad-blue)]">
                {formatInr(liqSavResult.liquidPostTaxValue)}
              </p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-1">
                Tax deferred until redemption
              </p>
            </div>
            <div className="artha-tile col-span-2">
              <p className="artha-eyebrow text-[10px]">LIQUID MF NET ADVANTAGE</p>
              <p className="artha-num text-2xl font-semibold text-[var(--ad-positive)]">
                +{formatInr(liqSavResult.postTaxGainAdvantage)}
              </p>
            </div>
          </div>
        </div>
      )}

      {view !== 'ppf-elss' && view !== 'liquid-savings' && (
        <div className="flex flex-col gap-5">
          <div className="artha-sheet flex flex-col gap-4">
            <div className="flex flex-wrap gap-1.5">
              {PRESET_BENCHMARKS.map((b) => (
                <button
                  key={b.schemeCode}
                  type="button"
                  aria-pressed={benchmarkA?.schemeCode === b.schemeCode}
                  onClick={() => setBenchmarkA(b)}
                  className="artha-chip text-xs"
                >
                  {b.schemeName.replace(/ - Direct Plan.*$/i, '')}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <span className="artha-eyebrow block mb-1.5">Benchmark Proxy A</span>
                <SchemeSearchCombobox value={benchmarkA} onChange={setBenchmarkA} showFilters={false} />
              </div>
              {view === 'rolling' && (
                <div>
                  <span className="artha-eyebrow block mb-1.5">Benchmark Proxy B (Compare)</span>
                  <SchemeSearchCombobox value={benchmarkB} onChange={setBenchmarkB} showFilters={false} />
                </div>
              )}
              {(view === 'monitor' || view === 'swp-stp') && (
                <div>
                  <span className="artha-eyebrow block mb-1.5">Compare Mutual Fund / Source Fund (Optional)</span>
                  <SchemeSearchCombobox value={fund} onChange={setFund} showFilters={false} />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">From</span>
                <BlueprintDatePicker ariaLabel="From Date" value={startDate} onChange={setStartDate} className="w-40" />
              </div>
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">To</span>
                <BlueprintDatePicker ariaLabel="To Date" value={endDate} onChange={setEndDate} className="w-40" />
              </div>
              <label className="flex flex-col gap-1">
                <span className="artha-eyebrow">Monthly Amount (₹)</span>
                <NumericInput step={1000} value={amount} onValueChange={setAmount} className="artha-input w-36 text-xs" />
              </label>
              <button type="button" onClick={runBenchmarkAnalysis} disabled={loading} className="artha-btn">
                {loading ? 'Fetching Benchmarks…' : 'Run Live Benchmark Analysis'}
              </button>
            </div>
            {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
          </div>

          {loading && <SuspenseLoader label="Fetching live AMFI benchmark index fund data…" />}

          {view === 'monitor' && monitorOut?.trailingBenchA && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                ['1Y Return', formatPct(monitorOut.trailingBenchA.return1Y, 2)],
                ['3Y CAGR', formatPct(monitorOut.trailingBenchA.return3Y, 2)],
                ['5Y CAGR', formatPct(monitorOut.trailingBenchA.return5Y, 2)],
                ['Inception', formatPct(monitorOut.trailingBenchA.returnInception, 2)],
                ...(monitorOut.capture
                  ? [
                      ['Fund Alpha', formatPct(monitorOut.capture.alphaPct, 2)],
                      ['Fund Beta', monitorOut.capture.beta?.toFixed(2) ?? '—'],
                      ['Up Capture %', formatPct(monitorOut.capture.upCapturePct, 1)],
                      ['Down Capture %', formatPct(monitorOut.capture.downCapturePct, 1)],
                    ]
                  : []),
              ].map(([lbl, val]) => (
                <div key={String(lbl)} className="artha-sheet">
                  <p className="artha-eyebrow text-[10px] mb-1">{lbl}</p>
                  <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">{val}</p>
                </div>
              ))}
            </div>
          )}

          {view === 'sip-lumpsum' && sipLumpOut && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="artha-sheet">
                <p className="artha-eyebrow mb-2">BENCHMARK HISTORICAL SIP</p>
                <p className="artha-num text-2xl font-semibold text-[var(--ad-blue)]">
                  {formatInr(sipLumpOut.sip.currentValue)}
                </p>
                <p className="text-xs text-[var(--ad-graphite)] mt-1">
                  Invested {formatInr(sipLumpOut.sip.totalInvested)} · XIRR {formatPct(sipLumpOut.sip.xirrPct, 2)}
                </p>
              </div>
              <div className="artha-sheet">
                <p className="artha-eyebrow mb-2">BENCHMARK HISTORICAL LUMPSUM</p>
                <p className="artha-num text-2xl font-semibold text-[var(--ad-positive)]">
                  {formatInr(sipLumpOut.lumpsum.currentValue)}
                </p>
                <p className="text-xs text-[var(--ad-graphite)] mt-1">
                  Invested {formatInr(sipLumpOut.lumpsum.initialInvestment)} · CAGR {formatPct(sipLumpOut.lumpsum.cagrPct, 2)}
                </p>
              </div>
            </div>
          )}

          {view === 'rolling' && rollingOut && (
            <BlueprintChartFrame
              title="3Y Rolling Returns — Benchmark A vs B"
              chartType="line"
              yAxisFormat="pct"
              data={rollingOut.chart}
              series={[
                { key: 'benchA', name: benchmarkA?.schemeName ?? 'Benchmark A', color: 'var(--ad-blue)' },
                ...(benchmarkB ? [{ key: 'benchB', name: benchmarkB.schemeName, color: 'var(--ad-ink)' }] : []),
              ]}
            />
          )}

          {view === 'swp-stp' && swpStpOut && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="artha-sheet">
                <p className="artha-eyebrow mb-2">BENCHMARK SWP RESULT</p>
                <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
                  Closing: {formatInr(swpStpOut.swp.closingValue)}
                </p>
                <p className="text-xs text-[var(--ad-graphite)] mt-1">
                  Total Withdrawn: {formatInr(swpStpOut.swp.totalWithdrawn)} · XIRR {formatPct(swpStpOut.swp.xirrPct, 2)}
                </p>
              </div>
              {swpStpOut.stp && (
                <div className="artha-sheet">
                  <p className="artha-eyebrow mb-2">BENCHMARK STP RESULT</p>
                  <p className="artha-num text-xl font-semibold text-[var(--ad-positive)]">
                    Combined: {formatInr(swpStpOut.stp.combinedClosingValue)}
                  </p>
                  <p className="text-xs text-[var(--ad-graphite)] mt-1">
                    XIRR {formatPct(swpStpOut.stp.combinedXirrPct, 2)}
                  </p>
                </div>
              )}
            </div>
          )}

          {view === 'assets' && assetChart.length > 0 && (
            <BlueprintChartFrame
              title="Indian Asset Classes Indexed Comparison (Base = 100)"
              chartType="line"
              yAxisFormat="number"
              csvFilename="arthadvisor-asset-class-comparison.csv"
              data={assetChart}
              series={[
                { key: 'nifty', name: 'Nifty 50', color: 'var(--ad-blue)' },
                { key: 'sensex', name: 'BSE Sensex', color: 'var(--ad-ink)' },
                { key: 'gold', name: 'Gold Fund', color: 'var(--ad-warning)' },
                { key: 'liquid', name: 'Liquid / Debt', color: 'var(--ad-positive)' },
              ]}
            />
          )}
        </div>
      )}
    </div>
  );
}

export default function ResearchBenchmarksPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading Benchmark tools…" />}>
      <BenchmarksInner />
    </Suspense>
  );
}
