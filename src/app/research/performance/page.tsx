'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Trash } from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { Reicon } from '@/components/icons/Reicon';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import {
  backtestHistoricalStepUpStp,
  backtestMultiSchemeSwp,
  calculateConsistencyScore,
  calculatePeriodicReturns,
  type CalendarYearReturnRow,
  type MonthlyReturnRow,
  type QuarterlyReturnRow,
} from '@/lib/finance/advisorkhojAnalytics';
import {
  backtestHistoricalLumpsum,
  backtestHistoricalSip,
  backtestHistoricalSwp,
  calculatePointToPointReturn,
  calculateTrailingReturns,
} from '@/lib/finance/quant';
import { formatInr, formatPct } from '@/lib/formatters';
import { useSchemeContext } from '@/lib/schemeContext';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

type PerfView =
  | 'trailing'
  | 'annual'
  | 'periodic'
  | 'p2p'
  | 'amc-monitor'
  | 'amc-sip'
  | 'amc-lumpsum'
  | 'amc-swp'
  | 'stepup-stp'
  | 'multi-swp';

interface AmcBatchRow {
  schemeCode: number;
  schemeName: string;
  return1Y: number | null;
  return3Y: number | null;
  return5Y: number | null;
  sipValue?: number;
  sipXirr?: number | null;
  lumpsumValue?: number;
  lumpsumCagr?: number | null;
  swpClosing?: number;
  swpWithdrawn?: number;
  consistencyScore: number;
}

const MONTH_COLS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function PerformanceInner() {
  const searchParams = useSearchParams();
  const initialView = (searchParams.get('view') as PerfView | null) ?? 'trailing';
  const { activeScheme } = useSchemeContext();

  const [view, setView] = useState<PerfView>(initialView);
  const [schemes, setSchemes] = useState<MfSchemeSummary[]>(
    activeScheme ? [activeScheme] : [],
  );
  const [pickerVal, setPickerVal] = useState<MfSchemeSummary | null>(activeScheme);

  // Periodic & Trailing states
  const [trailingMap, setTrailingMap] = useState<
    Array<{ scheme: MfSchemeSummary; trailing: ReturnType<typeof calculateTrailingReturns> }>
  >([]);
  const [annualRows, setAnnualRows] = useState<CalendarYearReturnRow[]>([]);
  const [quarterlyRows, setQuarterlyRows] = useState<QuarterlyReturnRow[]>([]);
  const [monthlyRows, setMonthlyRows] = useState<MonthlyReturnRow[]>([]);

  // P2P multiple periods
  const [periods, setPeriods] = useState([
    { label: '2021–2023', from: '2021-01-01', to: '2023-12-31' },
    { label: '2023–2026', from: '2023-01-01', to: new Date().toISOString().slice(0, 10) },
  ]);
  const [p2pGrid, setP2pGrid] = useState<Array<{ name: string; values: Array<number | null> }>>([]);

  // AMC / Category monitor & SIP/Lumpsum/SWP AMC-wise
  const [amcs, setAmcs] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [selectedAmc, setSelectedAmc] = useState('all');
  const [selectedCat, setSelectedCat] = useState('all');
  const [amcRows, setAmcRows] = useState<AmcBatchRow[]>([]);

  // Step-Up STP & Multi-Scheme SWP
  const [targetScheme, setTargetScheme] = useState<MfSchemeSummary | null>(null);
  const [corpus, setCorpus] = useState(1_200_000);
  const [monthlyAmt, setMonthlyAmt] = useState(15_000);
  const [stepUpPct, setStepUpPct] = useState(10);
  const [startIso, setStartIso] = useState('2021-04-01');
  const [endIso, setEndIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [stpOut, setStpOut] = useState<ReturnType<typeof backtestHistoricalStepUpStp> | null>(null);
  const [multiSwpOut, setMultiSwpOut] = useState<ReturnType<typeof backtestMultiSchemeSwp> | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/mf/catalog?limit=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.amcs)) {
          setAmcs(d.amcs);
          if (d.amcs.length > 0) setSelectedAmc(d.amcs.find((a: string) => /sbi/i.test(a)) ?? d.amcs[0]);
        }
        if (Array.isArray(d?.categories)) setCategories(d.categories);
      })
      .catch(() => {});
  }, []);

  async function fetchNav(code: number | string): Promise<NavPoint[]> {
    const r = await fetch(`/api/mf/${code}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j: MfNavSeriesResponse = await r.json();
    return j.navSeries ?? [];
  }

  async function runSingleOrMultiSchemeView() {
    const list = schemes.length > 0 ? schemes : pickerVal ? [pickerVal] : [];
    if (list.length === 0) {
      setError('Add or select at least one scheme first.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const seriesList = await Promise.all(
        list.map(async (s) => ({ scheme: s, series: await fetchNav(s.sifCode ?? s.schemeCode) })),
      );

      setTrailingMap(
        seriesList.map(({ scheme, series }) => ({
          scheme,
          trailing: calculateTrailingReturns(series),
        })),
      );

      const primarySeries = seriesList[0].series;
      const periodic = calculatePeriodicReturns(primarySeries);
      setAnnualRows(periodic.annual);
      setQuarterlyRows(periodic.quarterly);
      setMonthlyRows(periodic.monthly);

      setP2pGrid(
        seriesList.map(({ scheme, series }) => ({
          name: scheme.schemeName,
          values: periods.map((p) => {
            const res = calculatePointToPointReturn(series, p.from, p.to);
            return res ? (res.cagrPct ?? res.absolutePct) : null;
          }),
        })),
      );

      if (view === 'stepup-stp') {
        if (!targetScheme) {
          setError('Select a Target Equity scheme for Step-Up STP.');
          return;
        }
        const targetNav = await fetchNav(targetScheme.sifCode ?? targetScheme.schemeCode);
        setStpOut(
          backtestHistoricalStepUpStp(
            primarySeries,
            targetNav,
            startIso,
            endIso,
            corpus,
            monthlyAmt,
            stepUpPct,
          ),
        );
      }

      if (view === 'multi-swp') {
        const w = 100 / seriesList.length;
        setMultiSwpOut(
          backtestMultiSchemeSwp(
            seriesList.map(({ scheme, series }) => ({
              label: scheme.schemeName.slice(0, 32),
              weightPct: w,
              series,
            })),
            startIso,
            endIso,
            corpus,
            monthlyAmt,
            stepUpPct,
          ),
        );
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to compute performance metrics');
    } finally {
      setLoading(false);
    }
  }

  async function runAmcBatchMonitor() {
    setLoading(true);
    setError('');
    setAmcRows([]);
    try {
      const sp = new URLSearchParams({
        amc: selectedAmc,
        category: selectedCat,
        plan: 'Direct',
        option: 'Growth',
        limit: '15',
      });
      const res = await fetch(`/api/mf/catalog?${sp.toString()}`);
      const json = await res.json();
      const candidates: MfSchemeSummary[] = json.results ?? [];
      const rows: AmcBatchRow[] = [];
      for (let i = 0; i < candidates.length; i += 5) {
        const batch = candidates.slice(i, i + 5);
        const batchRes = await Promise.all(
          batch.map(async (s) => {
            try {
              const series = await fetchNav(s.sifCode ?? s.schemeCode);
              if (series.length < 30) return null;
              const cons = calculateConsistencyScore(series);
              const sip = backtestHistoricalSip(series, startIso, endIso, monthlyAmt, 0);
              const lump = backtestHistoricalLumpsum(series, startIso, endIso, corpus);
              const swp = backtestHistoricalSwp(series, startIso, endIso, corpus, monthlyAmt, 0);
              return {
                schemeCode: s.schemeCode,
                schemeName: s.schemeName,
                return1Y: cons.return1Y,
                return3Y: cons.return3Y,
                return5Y: cons.return5Y,
                sipValue: sip.currentValue,
                sipXirr: sip.xirrPct,
                lumpsumValue: lump.currentValue,
                lumpsumCagr: lump.cagrPct,
                swpClosing: swp.closingValue,
                swpWithdrawn: swp.totalWithdrawn,
                consistencyScore: cons.score,
              };
            } catch {
              return null;
            }
          }),
        );
        for (const row of batchRes) {
          if (row) rows.push(row);
        }
      }
      if (view === 'amc-sip') rows.sort((a, b) => (b.sipXirr ?? -99) - (a.sipXirr ?? -99));
      else if (view === 'amc-lumpsum') rows.sort((a, b) => (b.lumpsumCagr ?? -99) - (a.lumpsumCagr ?? -99));
      else if (view === 'amc-swp') rows.sort((a, b) => (b.swpClosing ?? 0) - (a.swpClosing ?? 0));
      else rows.sort((a, b) => b.consistencyScore - a.consistencyScore);
      setAmcRows(rows);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Batch AMC analysis failed');
    } finally {
      setLoading(false);
    }
  }

  const isAmcMode =
    view === 'amc-monitor' || view === 'amc-sip' || view === 'amc-lumpsum' || view === 'amc-swp';

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.8) // QUANTITATIVE PERFORMANCE COMPARISON</p>
          <h1 className="artha-display text-2xl sm:text-3xl">
            Trailing, Annual, Mly/Qly, P2P, Consistency &amp; AMC Batch Suite
          </h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        {[
          { id: 'trailing', label: 'Trailing & Compare' },
          { id: 'annual', label: 'Annual Returns' },
          { id: 'periodic', label: 'Mly / Qly Matrix' },
          { id: 'p2p', label: 'Multi-Period P2P' },
          { id: 'amc-monitor', label: 'AMC / Category & Consistency' },
          { id: 'amc-sip', label: 'AMC-Wise SIP Returns' },
          { id: 'amc-lumpsum', label: 'AMC-Wise Lumpsum' },
          { id: 'amc-swp', label: 'Top SWP Funds' },
          { id: 'stepup-stp', label: 'Step-Up STP' },
          { id: 'multi-swp', label: 'Multi-Scheme SWP' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id as PerfView)}
            className={`artha-chip text-xs ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!isAmcMode ? (
        <div className="artha-sheet flex flex-col gap-4 mb-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[260px]">
              <span className="artha-eyebrow block mb-1.5">
                {view === 'stepup-stp' ? 'Source Debt / Liquid Fund' : 'Add Schemes (MF or SIF) to Analyze / Compare'}
              </span>
              <SchemeSearchCombobox
                value={pickerVal}
                onChange={(s) => {
                  setPickerVal(s);
                  if (s && !schemes.some((x) => x.schemeCode === s.schemeCode)) {
                    setSchemes((prev) => [...prev.slice(0, 4), s]);
                  }
                }}
              />
            </div>
            {view === 'stepup-stp' && (
              <div className="flex-1 min-w-[260px]">
                <span className="artha-eyebrow block mb-1.5">Target Equity Fund</span>
                <SchemeSearchCombobox value={targetScheme} onChange={setTargetScheme} />
              </div>
            )}
          </div>

          {schemes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {schemes.map((s) => (
                <span
                  key={s.schemeCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[var(--ad-tile)] border border-[var(--ad-rule)] text-xs"
                >
                  <span>{s.schemeName}</span>
                  <button
                    type="button"
                    onClick={() => setSchemes((prev) => prev.filter((x) => x.schemeCode !== s.schemeCode))}
                    className="text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
                    aria-label="Remove scheme"
                  >
                    <Reicon icon={Trash} size={13} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {(view === 'p2p' || view === 'stepup-stp' || view === 'multi-swp') && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">Start Date</span>
                <BlueprintDatePicker ariaLabel="Start Date" value={startIso} onChange={setStartIso} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">End Date</span>
                <BlueprintDatePicker ariaLabel="End Date" value={endIso} onChange={setEndIso} />
              </div>
              <label className="flex flex-col gap-1">
                <span className="artha-eyebrow">Corpus (₹)</span>
                <NumericInput step={50000} value={corpus} onValueChange={setCorpus} className="artha-input text-xs" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="artha-eyebrow">Monthly Draw/Transfer (₹)</span>
                <NumericInput step={1000} value={monthlyAmt} onValueChange={setMonthlyAmt} className="artha-input text-xs" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="artha-eyebrow">Step-Up (% / yr)</span>
                <NumericInput value={stepUpPct} onValueChange={setStepUpPct} className="artha-input text-xs" />
              </label>
            </div>
          )}

          {view === 'p2p' && (
            <div className="flex flex-wrap items-center gap-2">
              {periods.map((p, idx) => (
                <div key={idx} className="flex items-center gap-1.5 artha-tile py-1.5 px-2.5 text-xs">
                  <BlueprintDatePicker
                    ariaLabel={`Period ${idx + 1} start`}
                    compact
                    className="w-28"
                    value={p.from}
                    onChange={(val) =>
                      setPeriods((arr) =>
                        arr.map((row, i) => (i === idx ? { ...row, from: val, label: `${val.slice(0, 4)}–${row.to.slice(0, 4)}` } : row)),
                      )
                    }
                  />
                  <span>→</span>
                  <BlueprintDatePicker
                    ariaLabel={`Period ${idx + 1} end`}
                    compact
                    className="w-28"
                    value={p.to}
                    onChange={(val) =>
                      setPeriods((arr) =>
                        arr.map((row, i) => (i === idx ? { ...row, to: val, label: `${row.from.slice(0, 4)}–${val.slice(0, 4)}` } : row)),
                      )
                    }
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  setPeriods((p) => [...p, { label: 'New Period', from: '2020-01-01', to: '2024-01-01' }])
                }
                className="artha-btn-outline text-xs"
              >
                <Reicon icon={Plus} size={14} /> Add Period
              </button>
            </div>
          )}

          <div>
            <button type="button" onClick={runSingleOrMultiSchemeView} disabled={loading} className="artha-btn">
              {loading ? 'Running Calculations…' : 'Compute Quantitative Output'}
            </button>
          </div>
          {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
        </div>
      ) : (
        <div className="artha-sheet flex flex-col gap-4 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="flex flex-col gap-1">
              <span className="artha-eyebrow">AMC / SIF House</span>
              <BlueprintSelect
                ariaLabel="AMC or SIF House"
                value={selectedAmc}
                onChange={setSelectedAmc}
                options={[
                  { value: 'all', label: 'All AMCs & SIFs' },
                  ...amcs.map((a) => ({ value: a, label: a })),
                ]}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="artha-eyebrow">Category</span>
              <BlueprintSelect
                ariaLabel="SEBI Category"
                value={selectedCat}
                onChange={setSelectedCat}
                options={[
                  { value: 'all', label: 'All Categories' },
                  ...categories.map((c) => ({ value: c, label: c })),
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">From</span>
                <BlueprintDatePicker ariaLabel="From Date" value={startIso} onChange={setStartIso} />
              </div>
              <div className="flex flex-col gap-1">
                <span className="artha-eyebrow">To</span>
                <BlueprintDatePicker ariaLabel="To Date" value={endIso} onChange={setEndIso} />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" onClick={runAmcBatchMonitor} disabled={loading} className="artha-btn">
              {loading ? 'Computing Batch Backtests…' : 'Run Live AMC / Category Monitor'}
            </button>
            {amcRows.length > 0 && <CsvExportButton filename="arthadvisor-amc-performance.csv" rows={amcRows.map((r) => ({ ...r }))} />}
          </div>
          {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
        </div>
      )}

      {loading && <SuspenseLoader label="Fetching live AMFI NAV series…" />}

      {/* Views Output */}
      {!loading && view === 'trailing' && trailingMap.length > 0 && (
        <div className="artha-sheet overflow-x-auto">
          <p className="artha-eyebrow mb-3">MULTI-SCHEME TRAILING RETURNS COMPARISON</p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--ad-rule)]">
                <th className="text-left py-2 pr-3 artha-eyebrow">Scheme</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">1M</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">3M</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">6M</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">1Y</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">3Y CAGR</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">5Y CAGR</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">10Y CAGR</th>
                <th className="text-right py-2 artha-eyebrow">Inception</th>
              </tr>
            </thead>
            <tbody>
              {trailingMap.map(({ scheme, trailing }) => (
                <tr key={scheme.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2 pr-3 font-medium">{scheme.schemeName}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return1M, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return3M, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return6M, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">{formatPct(trailing.return1Y, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return3Y, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return5Y, 2)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(trailing.return10Y, 2)}</td>
                  <td className="py-2 text-right artha-num">{formatPct(trailing.returnInception, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && view === 'annual' && annualRows.length > 0 && (
        <div className="flex flex-col gap-5">
          <BlueprintChartFrame
            title={`Calendar-Year Returns (%) — ${schemes[0]?.schemeName ?? ''}`}
            chartType="bar"
            yAxisFormat="pct"
            csvFilename="arthadvisor-annual-returns.csv"
            data={[...annualRows].reverse().map((r) => ({ label: String(r.year), returnPct: Number(r.returnPct.toFixed(2)) }))}
            series={[{ key: 'returnPct', name: 'Calendar Year Return %', color: 'var(--ad-blue)' }]}
          />
        </div>
      )}

      {!loading && view === 'periodic' && quarterlyRows.length > 0 && (
        <div className="flex flex-col gap-6">
          <div className="artha-sheet overflow-x-auto">
            <p className="artha-eyebrow mb-3">QUARTERLY RETURNS MATRIX (%)</p>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-3 artha-eyebrow">Year</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Q1</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Q2</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Q3</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Q4</th>
                  <th className="text-right py-2 artha-eyebrow">Annual</th>
                </tr>
              </thead>
              <tbody>
                {quarterlyRows.map((r) => (
                  <tr key={r.year} className="border-b border-[var(--ad-rule)]/50">
                    <td className="py-2 pr-3 artha-mono font-semibold">{r.year}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.q1, 1)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.q2, 1)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.q3, 1)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.q4, 1)}</td>
                    <td className="py-2 text-right artha-num font-semibold text-[var(--ad-blue)]">{formatPct(r.annual, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="artha-sheet overflow-x-auto">
            <p className="artha-eyebrow mb-3">MONTHLY RETURNS HEATMAP (%)</p>
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-2 artha-eyebrow">Yr</th>
                  {MONTH_COLS.map((m) => (
                    <th key={m} className="text-right py-2 px-1.5 artha-eyebrow">{m}</th>
                  ))}
                  <th className="text-right py-2 pl-2 artha-eyebrow">Ann</th>
                </tr>
              </thead>
              <tbody>
                {monthlyRows.map((r) => (
                  <tr key={r.year} className="border-b border-[var(--ad-rule)]/50">
                    <td className="py-1.5 pr-2 artha-mono font-semibold">{r.year}</td>
                    {r.months.map((v, idx) => (
                      <td
                        key={idx}
                        className={`py-1.5 px-1.5 text-right artha-num ${
                          v === null
                            ? 'text-[var(--ad-muted)]'
                            : v >= 0
                              ? 'text-[var(--ad-positive)]'
                              : 'text-[var(--ad-critical)]'
                        }`}
                      >
                        {v !== null ? `${v.toFixed(1)}%` : '—'}
                      </td>
                    ))}
                    <td className="py-1.5 pl-2 text-right artha-num font-semibold text-[var(--ad-blue)]">
                      {formatPct(r.annual, 1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && view === 'p2p' && p2pGrid.length > 0 && (
        <div className="artha-sheet overflow-x-auto">
          <p className="artha-eyebrow mb-3">POINT-TO-POINT RETURNS ACROSS SCHEMES &amp; PERIODS (CAGR / ABS %)</p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--ad-rule)]">
                <th className="text-left py-2 pr-3 artha-eyebrow">Scheme</th>
                {periods.map((p, i) => (
                  <th key={i} className="text-right py-2 pr-3 artha-eyebrow">
                    {p.from} → {p.to}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p2pGrid.map((row) => (
                <tr key={row.name} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2 pr-3 font-medium">{row.name}</td>
                  {row.values.map((v, i) => (
                    <td key={i} className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                      {formatPct(v, 2)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && isAmcMode && amcRows.length > 0 && (
        <div className="artha-sheet overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[var(--ad-rule)]">
                <th className="text-left py-2 pr-3 artha-eyebrow">Scheme</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">Consistency</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">1Y</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">3Y</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">SIP Value / XIRR</th>
                <th className="text-right py-2 pr-3 artha-eyebrow">Lumpsum / CAGR</th>
                <th className="text-right py-2 artha-eyebrow">SWP Closing</th>
              </tr>
            </thead>
            <tbody>
              {amcRows.map((r) => (
                <tr key={r.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2 pr-3 font-medium">{r.schemeName}</td>
                  <td className="py-2 pr-3 text-right">
                    <span className="artha-pill text-[10px]">{r.consistencyScore}/100</span>
                  </td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return1Y, 1)}</td>
                  <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return3Y, 1)}</td>
                  <td className="py-2 pr-3 text-right artha-num text-[var(--ad-blue)]">
                    {formatInr(r.sipValue ?? 0)} ({formatPct(r.sipXirr ?? null, 1)})
                  </td>
                  <td className="py-2 pr-3 text-right artha-num">
                    {formatInr(r.lumpsumValue ?? 0)} ({formatPct(r.lumpsumCagr ?? null, 1)})
                  </td>
                  <td className="py-2 text-right artha-num text-[var(--ad-positive)] font-semibold">
                    {formatInr(r.swpClosing ?? 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!loading && view === 'stepup-stp' && stpOut && (
        <div className="artha-sheet flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">TOTAL TRANSFERRED</p>
              <p className="artha-num text-xl font-semibold">{formatInr(stpOut.totalTransferred)}</p>
            </div>
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">COMBINED CLOSING</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(stpOut.combinedClosingValue)}
              </p>
            </div>
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">XIRR</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-positive)]">
                {formatPct(stpOut.combinedXirrPct, 2)}
              </p>
            </div>
          </div>
          <BlueprintChartFrame
            title="Step-Up STP Growth"
            chartType="area"
            data={stpOut.timeline.map((p) => ({
              label: p.date.slice(0, 7),
              combined: Math.round(p.combinedValue),
              target: Math.round(p.targetValue),
            }))}
            series={[
              { key: 'combined', name: 'Combined Value', color: 'var(--ad-blue)' },
              { key: 'target', name: 'Target Equity', color: 'var(--ad-positive)' },
            ]}
          />
        </div>
      )}

      {!loading && view === 'multi-swp' && multiSwpOut && (
        <div className="artha-sheet flex flex-col gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">TOTAL WITHDRAWN</p>
              <p className="artha-num text-xl font-semibold">{formatInr(multiSwpOut.totalWithdrawn)}</p>
            </div>
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">CLOSING PORTFOLIO</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(multiSwpOut.closingValue)}
              </p>
            </div>
            <div className="artha-tile">
              <p className="artha-eyebrow text-[10px]">PORTFOLIO XIRR</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-positive)]">
                {formatPct(multiSwpOut.xirrPct, 2)}
              </p>
            </div>
          </div>
          <BlueprintChartFrame
            title="Multi-Scheme Historical SWP Value"
            chartType="area"
            data={multiSwpOut.timeline.map((p) => ({
              label: p.date.slice(0, 7),
              value: Math.round(p.totalValue),
              withdrawn: Math.round(p.cumulativeWithdrawn),
            }))}
            series={[
              { key: 'value', name: 'Remaining Corpus', color: 'var(--ad-blue)' },
              { key: 'withdrawn', name: 'Cumulative Withdrawn', color: 'var(--ad-positive)' },
            ]}
          />
        </div>
      )}
    </div>
  );
}

export default function ResearchPerformancePage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading Performance suite…" />}>
      <PerformanceInner />
    </Suspense>
  );
}
