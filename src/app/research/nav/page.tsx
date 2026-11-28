'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import {
  calculateNavChangeAnd52W,
  type NavChangeAnd52WStats,
} from '@/lib/finance/advisorkhojAnalytics';
import { formatDateIn, formatPct } from '@/lib/formatters';
import { useSchemeContext } from '@/lib/schemeContext';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

type NavView = 'latest' | 'changes' | 'by-date';

interface LiveNavRow {
  schemeCode: number;
  sifCode?: string | null;
  schemeName: string;
  amcName: string;
  category: string;
  planType: string;
  optionType: string;
  segment: 'MF' | 'SIF';
  latestNav: number;
  latestDate: string;
}

interface HistoricalDateRow {
  scheme_name?: string;
  nav_name?: string;
  mf_name?: string;
  nav?: string | number;
  nav_date?: string;
  isin_div_payout_growth?: string;
}

function NavDeskInner() {
  const searchParams = useSearchParams();
  const initialView = (searchParams.get('view') as NavView | null) ?? 'latest';
  const initialSeg = (searchParams.get('segment')?.toUpperCase() as 'ALL' | 'MF' | 'SIF') ?? 'ALL';

  const { activeScheme, setActiveScheme } = useSchemeContext();
  const [view, setView] = useState<NavView>(initialView);
  const [segment, setSegment] = useState<'ALL' | 'MF' | 'SIF'>(
    initialSeg === 'MF' || initialSeg === 'SIF' ? initialSeg : 'ALL',
  );
  const [q, setQ] = useState('');
  const [amcFilter, setAmcFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState<'all' | 'Direct' | 'Regular'>('Direct');
  const [optionFilter, setOptionFilter] = useState<'all' | 'Growth' | 'IDCW'>('Growth');
  const [amcs, setAmcs] = useState<string[]>([]);
  const [latestRows, setLatestRows] = useState<LiveNavRow[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [loadingLatest, setLoadingLatest] = useState(false);

  // Changes & 52-week view
  const [selectedScheme, setSelectedScheme] = useState<MfSchemeSummary | null>(activeScheme);
  const [navStats, setNavStats] = useState<NavChangeAnd52WStats | null>(null);
  const [navHistory, setNavHistory] = useState<NavPoint[]>([]);
  const [loadingChanges, setLoadingChanges] = useState(false);
  const [changesError, setChangesError] = useState('');

  // By Date view
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 3);
    return d.toISOString().slice(0, 10);
  });
  const [dateAmc, setDateAmc] = useState('all');
  const [dateRows, setDateRows] = useState<HistoricalDateRow[]>([]);
  const [loadingDate, setLoadingDate] = useState(false);

  useEffect(() => {
    fetch('/api/mf/catalog?limit=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.amcs)) setAmcs(d.amcs);
      })
      .catch(() => {});
  }, []);

  const loadLatestNavs = useCallback(async () => {
    setLoadingLatest(true);
    try {
      const sp = new URLSearchParams({
        segment,
        amc: amcFilter,
        plan: planFilter,
        option: optionFilter,
        limit: '200',
      });
      if (q.trim()) sp.set('q', q.trim());
      const res = await fetch(`/api/amfi/nav?${sp.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setLatestRows(json.rows ?? []);
      setTotalMatches(json.totalMatches ?? 0);
    } catch {
      setLatestRows([]);
    } finally {
      setLoadingLatest(false);
    }
  }, [segment, amcFilter, planFilter, optionFilter, q]);

  useEffect(() => {
    if (view !== 'latest') return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadLatestNavs();
    });
    return () => {
      active = false;
    };
  }, [view, loadLatestNavs]);

  async function inspectScheme52W(scheme: MfSchemeSummary | null) {
    if (!scheme) return;
    setSelectedScheme(scheme);
    setActiveScheme(scheme);
    setLoadingChanges(true);
    setChangesError('');
    try {
      const res = await fetch(`/api/mf/${scheme.sifCode ?? scheme.schemeCode}`);
      if (!res.ok) throw new Error(`Failed to fetch NAV series (${res.status})`);
      const json: MfNavSeriesResponse = await res.json();
      const series = json.navSeries ?? [];
      setNavHistory(series);
      setNavStats(calculateNavChangeAnd52W(series));
    } catch (e: unknown) {
      setChangesError(e instanceof Error ? e.message : 'Failed to inspect scheme NAV');
    } finally {
      setLoadingChanges(false);
    }
  }

  async function loadHistoricalDateNavs() {
    setLoadingDate(true);
    try {
      const sp = new URLSearchParams({
        date: targetDate,
        amc: dateAmc,
        limit: '250',
      });
      if (q.trim()) sp.set('q', q.trim());
      const res = await fetch(`/api/amfi/nav?${sp.toString()}`);
      const json = await res.json();
      setDateRows(json.rows ?? []);
    } catch {
      setDateRows([]);
    } finally {
      setLoadingDate(false);
    }
  }

  const chartData = navHistory
    .slice(-365)
    .filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 80)) === 0 || i === arr.length - 1)
    .map((p) => ({ label: p.date, nav: p.nav }));

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(05.1) // LIVE AMFI NAV DESK</p>
          <h1 className="ad-display text-2xl sm:text-3xl">
            Mutual Fund &amp; SIF NAV Desk
          </h1>
        </div>
        <PrintDossierButton />
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-nowrap sm:flex-wrap gap-2 mb-6 overflow-x-auto pb-1" role="tablist">
        {[
          { id: 'latest', label: 'Latest NAV & SIF NAV' },
          { id: 'changes', label: '52-Week High/Low & NAV Change' },
          { id: 'by-date', label: 'NAV by AMC & Historical Date' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id as NavView)}
            className={`ad-chip text-xs whitespace-nowrap shrink-0 ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === 'latest' && (
        <div className="flex flex-col gap-5">
          <div className="ad-sheet flex flex-col gap-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search fund, SIF, ISIN, or scheme code…"
                className="ad-input text-xs"
              />
              <BlueprintSelect
                ariaLabel="Filter AMCs"
                value={amcFilter}
                onChange={setAmcFilter}
                options={[
                  { value: 'all', label: `All AMCs & SIFs (${amcs.length || '75'})` },
                  ...amcs.map((a) => ({ value: a, label: a })),
                ]}
              />
              <div className="flex flex-wrap gap-1.5">
                {(['ALL', 'MF', 'SIF'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={segment === s}
                    onClick={() => setSegment(s)}
                    className="ad-chip text-xs"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(['Direct', 'Regular', 'all'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={planFilter === p}
                    onClick={() => setPlanFilter(p)}
                    className="ad-chip text-xs"
                  >
                    {p === 'all' ? 'All Plans' : p}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex gap-1.5">
                {(['Growth', 'IDCW', 'all'] as const).map((o) => (
                  <button
                    key={o}
                    type="button"
                    aria-pressed={optionFilter === o}
                    onClick={() => setOptionFilter(o)}
                    className="ad-chip text-xs"
                  >
                    {o === 'all' ? 'All Options' : o}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-3">
                <span className="ad-mono text-xs text-[var(--ad-muted)]">
                  Showing {latestRows.length} of {totalMatches.toLocaleString('en-IN')} matches
                </span>
                <CsvExportButton
                  filename={`arthadvisor-${segment.toLowerCase()}-nav.csv`}
                  rows={latestRows.map((r) => ({ ...r }))}
                />
              </div>
            </div>
          </div>

          <div className="ad-sheet ad-table-scroll overflow-x-auto">
            {loadingLatest ? (
              <SuspenseLoader label="Fetching live AMFI NAVAll & SIF_NAVAll…" />
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2 pr-3 ad-eyebrow">Code</th>
                    <th className="text-left py-2 pr-3 ad-eyebrow">Scheme</th>
                    <th className="text-left py-2 pr-3 ad-eyebrow">Category</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">Latest NAV</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">Date</th>
                    <th className="text-right py-2 ad-eyebrow">Inspect</th>
                  </tr>
                </thead>
                <tbody>
                  {latestRows.map((row) => (
                    <tr key={`${row.segment}-${row.schemeCode}`} className="border-b border-[var(--ad-rule)]/50">
                      <td className="py-2 pr-3 ad-mono text-[var(--ad-muted)]">
                        {row.sifCode ?? `#${row.schemeCode}`}
                      </td>
                      <td className="py-2 pr-3">
                        <p className="font-medium text-[var(--ad-ink)]">{row.schemeName}</p>
                        <p className="ad-mono text-[10px] text-[var(--ad-muted)]">{row.amcName}</p>
                      </td>
                      <td className="py-2 pr-3 text-[var(--ad-graphite)]">
                        {row.segment === 'SIF' && (
                          <span className="ad-pill text-[10px] mr-1.5">SIF</span>
                        )}
                        {row.category}
                      </td>
                      <td className="py-2 pr-3 text-right ad-num font-semibold text-[var(--ad-blue)]">
                        ₹{row.latestNav.toFixed(4)}
                      </td>
                      <td className="py-2 pr-3 text-right ad-mono text-[var(--ad-muted)]">
                        {row.latestDate}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setView('changes');
                            inspectScheme52W({
                              schemeCode: row.schemeCode,
                              sifCode: row.sifCode,
                              segment: row.segment,
                              schemeName: row.schemeName,
                              planType: row.planType as 'Direct' | 'Regular' | 'Unknown',
                              optionType: row.optionType as 'Growth' | 'IDCW' | 'Other',
                            });
                          }}
                          className="ad-btn-outline text-[11px] px-2.5"
                        >
                          52W / History
                        </button>
                      </td>
                    </tr>
                  ))}
                  {latestRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-[var(--ad-muted)]">
                        No schemes match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {view === 'changes' && (
        <div className="flex flex-col gap-5">
          <div className="ad-sheet flex flex-col gap-4">
            <SchemeSearchCombobox
              value={selectedScheme}
              onChange={(s) => {
                setSelectedScheme(s);
                if (s) inspectScheme52W(s);
              }}
              placeholder="Search ANY MF or SIF scheme for 52W High/Low & NAV change…"
            />
            {changesError && <p className="text-xs text-[var(--ad-critical)]">{changesError}</p>}
          </div>

          {loadingChanges && <SuspenseLoader label="Computing 52W High/Low & NAV Change…" />}

          {navStats && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="ad-sheet">
                  <p className="ad-eyebrow text-[10px] mb-1">Latest NAV</p>
                  <p className="ad-num text-2xl font-semibold text-[var(--ad-blue)]">
                    ₹{navStats.latestNav.toFixed(4)}
                  </p>
                  <p className="ad-mono text-[10px] text-[var(--ad-muted)] mt-1">
                    {formatDateIn(navStats.latestDate)}
                  </p>
                </div>
                <div className="ad-sheet">
                  <p className="ad-eyebrow text-[10px] mb-1">52-Week High</p>
                  <p className="ad-num text-2xl font-semibold text-[var(--ad-positive)]">
                    ₹{navStats.high52w.toFixed(4)}
                  </p>
                  <p className="ad-mono text-[10px] text-[var(--ad-muted)] mt-1">
                    {formatPct(navStats.pctFrom52wHigh, 2)} from peak ({formatDateIn(navStats.high52wDate)})
                  </p>
                </div>
                <div className="ad-sheet">
                  <p className="ad-eyebrow text-[10px] mb-1">52-Week Low</p>
                  <p className="ad-num text-2xl font-semibold text-[var(--ad-warning)]">
                    ₹{navStats.low52w.toFixed(4)}
                  </p>
                  <p className="ad-mono text-[10px] text-[var(--ad-muted)] mt-1">
                    +{formatPct(navStats.pctAbove52wLow, 2)} above low ({formatDateIn(navStats.low52wDate)})
                  </p>
                </div>
                <div className="ad-sheet">
                  <p className="ad-eyebrow text-[10px] mb-1">1D / 1Y Change</p>
                  <p className="ad-num text-lg font-semibold">
                    {navStats.change1D ? `${formatPct(navStats.change1D.pct, 2)}` : '—'} /{' '}
                    {navStats.change1Y ? `${formatPct(navStats.change1Y.pct, 2)}` : '—'}
                  </p>
                  <div className="mt-2">
                    <Link href="/quant-lab/backtest" className="text-xs text-[var(--ad-blue)] underline">
                      Backtest in Quant Lab →
                    </Link>
                  </div>
                </div>
              </div>

              <div className="ad-sheet ad-table-scroll overflow-x-auto">
                <p className="ad-eyebrow mb-3">NAV CHANGE HORIZONS</p>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      <th className="text-left py-2 ad-eyebrow">Horizon</th>
                      <th className="text-right py-2 ad-eyebrow">NAV Change (₹)</th>
                      <th className="text-right py-2 ad-eyebrow">Change (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['1 Day', navStats.change1D],
                      ['1 Week', navStats.change1W],
                      ['1 Month', navStats.change1M],
                      ['3 Months', navStats.change3M],
                      ['6 Months', navStats.change6M],
                      ['1 Year', navStats.change1Y],
                    ].map(([label, ch]) => {
                      const val = ch as { inr: number; pct: number } | null;
                      return (
                        <tr key={String(label)} className="border-b border-[var(--ad-rule)]/50">
                          <td className="py-2 font-medium">{String(label)}</td>
                          <td className="py-2 text-right ad-num">
                            {val ? `${val.inr >= 0 ? '+' : ''}₹${val.inr.toFixed(4)}` : '—'}
                          </td>
                          <td
                            className={`py-2 text-right ad-num font-semibold ${
                              !val
                                ? 'text-[var(--ad-muted)]'
                                : val.pct >= 0
                                  ? 'text-[var(--ad-positive)]'
                                  : 'text-[var(--ad-critical)]'
                            }`}
                          >
                            {val ? formatPct(val.pct, 2) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {chartData.length > 1 && (
                <BlueprintChartFrame
                  title={`Historical NAV Curve — ${selectedScheme?.schemeName ?? ''}`}
                  chartType="area"
                  yAxisFormat="number"
                  csvFilename="arthadvisor-historical-nav.csv"
                  data={chartData}
                  series={[{ key: 'nav', name: 'NAV (₹)', color: 'var(--ad-blue)' }]}
                />
              )}
            </>
          )}
        </div>
      )}

      {view === 'by-date' && (
        <div className="flex flex-col gap-5">
          <div className="ad-sheet flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">AMFI Historical Date</span>
              <BlueprintDatePicker
                ariaLabel="AMFI Historical Date"
                value={targetDate}
                max={new Date().toISOString().slice(0, 10)}
                onChange={setTargetDate}
                className="w-44"
              />
            </div>
            <div className="flex flex-col gap-1.5 flex-1 min-w-[240px]">
              <span className="ad-eyebrow">Filter by AMC</span>
              <BlueprintSelect
                ariaLabel="Historical Date AMC Filter"
                value={dateAmc}
                onChange={setDateAmc}
                options={[
                  { value: 'all', label: 'All Mutual Funds' },
                  ...amcs.map((a) => ({
                    value: a,
                    label: a.replace(/\s+(Asset|Funds|Investment).*$/i, ''),
                    hint: a,
                  })),
                ]}
              />
            </div>
            <button type="button" onClick={loadHistoricalDateNavs} className="ad-btn">
              Fetch AMFI Snapshot
            </button>
          </div>

          <div className="ad-sheet ad-table-scroll overflow-x-auto">
            {loadingDate ? (
              <SuspenseLoader label="Querying AMFI Historical Date Registry…" />
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2 pr-3 ad-eyebrow">AMC</th>
                    <th className="text-left py-2 pr-3 ad-eyebrow">Scheme</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">NAV (₹)</th>
                    <th className="text-right py-2 ad-eyebrow">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {dateRows.map((r, i) => (
                    <tr key={i} className="border-b border-[var(--ad-rule)]/50">
                      <td className="py-2 pr-3 text-[var(--ad-muted)]">{r.mf_name}</td>
                      <td className="py-2 pr-3 font-medium">{r.nav_name ?? r.scheme_name}</td>
                      <td className="py-2 pr-3 text-right ad-num font-semibold text-[var(--ad-blue)]">
                        ₹{r.nav}
                      </td>
                      <td className="py-2 text-right ad-mono text-[var(--ad-muted)]">{r.nav_date}</td>
                    </tr>
                  ))}
                  {dateRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-[var(--ad-muted)]">
                        Choose a trading day (Mon–Fri, non-holiday) and click &ldquo;Fetch AMFI Snapshot&rdquo;.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ResearchNavPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading NAV desk…" />}>
      <NavDeskInner />
    </Suspense>
  );
}
