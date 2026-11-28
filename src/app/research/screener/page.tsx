'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SortableTh } from '@/components/SortableTh';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { useSortableTable } from '@/hooks/useSortableTable';
import { useTableKeyboardNav } from '@/hooks/useTableKeyboardNav';
import { calculateRiskMetrics, calculateTrailingReturns } from '@/lib/finance/quant';
import { formatDateIn, formatPct } from '@/lib/formatters';
import { useSchemeContext } from '@/lib/schemeContext';
import type { MfNavSeriesResponse, MfSchemeSummary } from '@/types/mf';

type ScreenerView = 'screener' | 'info' | 'volatility' | 'downside' | 'sharpe';

interface RankedScreenerRow {
  schemeCode: number;
  schemeName: string;
  return1Y: number | null;
  return3Y: number | null;
  volatility: number;
  downside: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
}

function ScreenerInner() {
  const searchParams = useSearchParams();
  const initialView = (searchParams.get('view') as ScreenerView | null) ?? 'screener';
  const initialPlan = searchParams.get('plan') ?? 'Direct';
  const initialOption = searchParams.get('option') ?? 'Growth';
  const { activeScheme, setActiveScheme, buildToolUrl } = useSchemeContext();

  const [view, setView] = useState<ScreenerView>(initialView);
  const [q, setQ] = useState('');
  const [amc, setAmc] = useState('all');
  const [category, setCategory] = useState('all');
  const [segment, setSegment] = useState<'all' | 'MF' | 'SIF'>('all');
  const [plan, setPlan] = useState(initialPlan);
  const [option, setOption] = useState(initialOption);
  const [activeOnly, setActiveOnly] = useState(true);

  const [amcs, setAmcs] = useState<string[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [results, setResults] = useState<MfSchemeSummary[]>([]);
  const [totalStats, setTotalStats] = useState<{
    totalCatalogSchemes: number;
    uniqueActiveFunds: number;
    activeSifSchemes: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  // Batch volatility / Sharpe ranking
  const [ranked, setRanked] = useState<RankedScreenerRow[]>([]);
  const [rankingLoading, setRankingLoading] = useState(false);

  // Dossier Info view
  const [dossier, setDossier] = useState<MfNavSeriesResponse | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);

  async function loadScreener() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        plan,
        option,
        amc,
        category,
        segment,
        activeOnly: activeOnly ? '1' : '0',
        limit: '250',
      });
      if (q.trim()) sp.set('q', q.trim());
      const res = await fetch(`/api/mf/catalog?${sp.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setAmcs(json.amcs ?? []);
      setCategories(json.categories ?? []);
      setTotalStats(json.stats ?? null);
      setResults(json.results ?? []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    const sp = new URLSearchParams({
      plan,
      option,
      amc,
      category,
      segment,
      activeOnly: activeOnly ? '1' : '0',
      limit: '250',
    });
    fetch(`/api/mf/catalog?${sp.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setAmcs(json.amcs ?? []);
        setCategories(json.categories ?? []);
        setTotalStats(json.stats ?? null);
        setResults(json.results ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [amc, category, segment, plan, option, activeOnly]);

  async function rankScreenerMetrics(mode: 'volatility' | 'downside' | 'sharpe') {
    setRankingLoading(true);
    setRanked([]);
    try {
      const candidates = results.filter((r) => r.segment !== 'SIF').slice(0, 15);
      const out: RankedScreenerRow[] = [];
      for (let i = 0; i < candidates.length; i += 5) {
        const batch = candidates.slice(i, i + 5);
        const batchRes = await Promise.all(
          batch.map(async (s) => {
            try {
              const r = await fetch(`/api/mf/${s.schemeCode}`);
              if (!r.ok) return null;
              const j: MfNavSeriesResponse = await r.json();
              const series = j.navSeries ?? [];
              if (series.length < 30) return null;
              const tr = calculateTrailingReturns(series);
              const risk = calculateRiskMetrics(series);
              return {
                schemeCode: s.schemeCode,
                schemeName: s.schemeName,
                return1Y: tr.return1Y,
                return3Y: tr.return3Y,
                volatility: risk.annualizedVolatilityPct,
                downside: risk.downsideDeviationPct,
                sharpeRatio: risk.sharpeRatio,
                sortinoRatio: risk.sortinoRatio,
                maxDrawdownPct: risk.maxDrawdownPct,
              };
            } catch {
              return null;
            }
          }),
        );
        for (const item of batchRes) {
          if (item) out.push(item);
        }
      }
      if (mode === 'volatility') out.sort((a, b) => a.volatility - b.volatility);
      else if (mode === 'downside') out.sort((a, b) => a.downside - b.downside);
      else out.sort((a, b) => b.sharpeRatio - a.sharpeRatio);
      setRanked(out);
    } finally {
      setRankingLoading(false);
    }
  }

  async function inspectFundDossier(s: MfSchemeSummary) {
    setActiveScheme(s);
    setView('info');
    setLoadingDossier(true);
    try {
      const r = await fetch(`/api/mf/${s.sifCode ?? s.schemeCode}`);
      if (r.ok) {
        setDossier(await r.json());
      }
    } finally {
      setLoadingDossier(false);
    }
  }

  useEffect(() => {
    if (view !== 'info' || dossier || !activeScheme) return;
    let active = true;
    fetch(`/api/mf/${activeScheme.sifCode ?? activeScheme.schemeCode}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setDossier(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [view, dossier, activeScheme]);

  const screenerSortCols = useMemo(
    () => [
      { key: 'schemeCode', getValue: (s: MfSchemeSummary) => s.schemeCode },
      { key: 'schemeName', getValue: (s: MfSchemeSummary) => s.schemeName },
      { key: 'category', getValue: (s: MfSchemeSummary) => s.category ?? '' },
      { key: 'latestNav', getValue: (s: MfSchemeSummary) => s.latestNav ?? null },
    ],
    [],
  );

  const {
    sortedRows: sortedResults,
    sort: screenerSort,
    toggleSort: toggleScreenerSort,
  } = useSortableTable(results, screenerSortCols);

  const screenerKbNav = useTableKeyboardNav(sortedResults.length, (idx) => {
    const item = sortedResults[idx];
    if (item) void inspectFundDossier(item);
  });

  const rankedSortCols = useMemo(
    () => [
      { key: 'schemeName', getValue: (r: RankedScreenerRow) => r.schemeName },
      { key: 'return1Y', getValue: (r: RankedScreenerRow) => r.return1Y },
      { key: 'return3Y', getValue: (r: RankedScreenerRow) => r.return3Y },
      { key: 'volatility', getValue: (r: RankedScreenerRow) => r.volatility },
      { key: 'downside', getValue: (r: RankedScreenerRow) => r.downside },
      { key: 'sharpeRatio', getValue: (r: RankedScreenerRow) => r.sharpeRatio },
      { key: 'maxDrawdownPct', getValue: (r: RankedScreenerRow) => r.maxDrawdownPct },
    ],
    [],
  );

  const {
    sortedRows: sortedRanked,
    sort: rankedSort,
    toggleSort: toggleRankedSort,
  } = useSortableTable(ranked, rankedSortCols);

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.6) // FULL AMFI UNIVERSE SCREENER</p>
          <h1 className="artha-display text-2xl sm:text-3xl">
            Fund Screener, Selector &amp; Volatility Rankings
          </h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1">
            {totalStats
              ? `${totalStats.uniqueActiveFunds.toLocaleString('en-IN')} active parent funds · ${totalStats.totalCatalogSchemes.toLocaleString('en-IN')} total schemes indexed (${totalStats.activeSifSchemes} SIF)`
              : 'All Indian AMCs & SIFs indexed'}
          </p>
        </div>
        <PrintDossierButton />
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        {[
          { id: 'screener', label: 'Fund Screener & Selector' },
          { id: 'volatility', label: 'Volatility Ranking' },
          { id: 'downside', label: 'Downside Volatility Ranking' },
          { id: 'sharpe', label: 'Risk-Adjusted Ranking' },
          { id: 'info', label: 'Mutual Fund Information Dossier' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id as ScreenerView)}
            className={`artha-chip text-xs ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view !== 'info' && (
        <div className="artha-sheet flex flex-col gap-3 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadScreener();
              }}
              placeholder="Search ANY fund, Jio, SIF, ISIN, AMC…"
              className="artha-input text-xs"
            />
            <BlueprintSelect
              ariaLabel="Screener AMC filter"
              value={amc}
              onChange={setAmc}
              options={[
                { value: 'all', label: `All AMCs & SIFs (${amcs.length})` },
                ...amcs.map((a) => ({ value: a, label: a })),
              ]}
            />
            <BlueprintSelect
              ariaLabel="Screener Category filter"
              value={category}
              onChange={setCategory}
              options={[
                { value: 'all', label: `All SEBI Categories (${categories.length})` },
                ...categories.map((c) => ({ value: c, label: c })),
              ]}
            />
            <div className="flex gap-2">
              <button type="button" onClick={loadScreener} className="artha-btn text-xs flex-1">
                Search Catalog
              </button>
              <CsvExportButton
                filename="arthadvisor-fund-screener.csv"
                rows={sortedResults.map((r) => ({ ...r }))}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {(['all', 'MF', 'SIF'] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={segment === s}
                onClick={() => setSegment(s)}
                className="artha-chip text-xs"
              >
                {s === 'all' ? 'MF + SIF' : s}
              </button>
            ))}
            {(['Direct', 'Regular', 'all'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={plan === p}
                onClick={() => setPlan(p)}
                className="artha-chip text-xs"
              >
                {p === 'all' ? 'All Plans' : p}
              </button>
            ))}
            {(['Growth', 'IDCW', 'all'] as const).map((o) => (
              <button
                key={o}
                type="button"
                aria-pressed={option === o}
                onClick={() => setOption(o)}
                className="artha-chip text-xs"
              >
                {o === 'all' ? 'All Opt' : o}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={activeOnly}
              onClick={() => setActiveOnly((v) => !v)}
              className="artha-chip text-xs ml-auto"
            >
              {activeOnly ? 'Active AMFI Only' : 'Include Legacy'}
            </button>
          </div>
        </div>
      )}

      {(view === 'volatility' || view === 'downside' || view === 'sharpe') && (
        <div className="artha-sheet flex flex-col gap-4 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--ad-graphite)]">
              Computes live Std Dev, Downside Deviation, Sharpe &amp; Sortino ratios for the top 15 schemes matching your current Screener filter.
            </p>
            <button
              type="button"
              onClick={() => rankScreenerMetrics(view)}
              disabled={rankingLoading || results.length === 0}
              className="artha-btn text-xs"
            >
              {rankingLoading ? 'Computing Risk Rankings…' : `Run ${view.toUpperCase()} Ranking`}
            </button>
          </div>

          {sortedRanked.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2 pr-3 artha-eyebrow">#</th>
                    <SortableTh label="Scheme" columnKey="schemeName" sort={rankedSort} onSort={toggleRankedSort} className="pr-3" />
                    <SortableTh label="1Y" columnKey="return1Y" sort={rankedSort} onSort={toggleRankedSort} align="right" className="pr-3" />
                    <SortableTh label="3Y CAGR" columnKey="return3Y" sort={rankedSort} onSort={toggleRankedSort} align="right" className="pr-3" />
                    <SortableTh label="Std Dev" columnKey="volatility" sort={rankedSort} onSort={toggleRankedSort} align="right" className="pr-3" />
                    <SortableTh label="Downside Dev" columnKey="downside" sort={rankedSort} onSort={toggleRankedSort} align="right" className="pr-3" />
                    <SortableTh label="Sharpe" columnKey="sharpeRatio" sort={rankedSort} onSort={toggleRankedSort} align="right" className="pr-3" />
                    <SortableTh label="MaxDD" columnKey="maxDrawdownPct" sort={rankedSort} onSort={toggleRankedSort} align="right" />
                  </tr>
                </thead>
                <tbody>
                  {sortedRanked.map((r, i) => (
                    <tr key={r.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                      <td className="py-2 pr-3 artha-mono text-[var(--ad-muted)]">{i + 1}</td>
                      <td className="py-2 pr-3 font-medium">{r.schemeName}</td>
                      <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return1Y, 1)}</td>
                      <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return3Y, 1)}</td>
                      <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-warning)]">
                        {formatPct(r.volatility, 2)}
                      </td>
                      <td className="py-2 pr-3 text-right artha-num">{formatPct(r.downside, 2)}</td>
                      <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                        {r.sharpeRatio.toFixed(2)}
                      </td>
                      <td className="py-2 text-right artha-num">{formatPct(r.maxDrawdownPct, 1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {view === 'info' && (
        <div className="flex flex-col gap-5">
          {loadingDossier && <SuspenseLoader label="Fetching scheme master info & NAV history…" />}
          {dossier && (
            <>
              <div className="artha-sheet grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-3 border-b border-[var(--ad-rule)] pb-3">
                  <p className="artha-eyebrow text-[10px]">
                    {dossier.meta.fund_house} · {dossier.meta.sif_code ?? `#${dossier.meta.scheme_code}`}
                  </p>
                  <h2 className="text-xl font-semibold mt-1">{dossier.meta.scheme_name}</h2>
                </div>
                <div className="artha-tile">
                  <p className="artha-eyebrow text-[10px]">CATEGORY</p>
                  <p className="text-sm font-medium mt-1">{dossier.meta.scheme_category}</p>
                </div>
                <div className="artha-tile">
                  <p className="artha-eyebrow text-[10px]">ISIN GROWTH / IDCW</p>
                  <p className="artha-mono text-xs mt-1">{dossier.meta.isin_growth ?? '—'}</p>
                </div>
                <div className="artha-tile">
                  <p className="artha-eyebrow text-[10px]">LAUNCH DATE / MIN AMOUNT</p>
                  <p className="artha-mono text-xs mt-1">
                    {dossier.meta.launch_date ?? '—'} · ₹{dossier.meta.min_investment ?? '5000'}
                  </p>
                </div>
              </div>

              {dossier.navSeries.length > 1 && (
                <BlueprintChartFrame
                  title={`Full Historical NAV — ${dossier.meta.scheme_name}`}
                  chartType="area"
                  yAxisFormat="number"
                  data={dossier.navSeries
                    .filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 80)) === 0 || i === a.length - 1)
                    .map((p) => ({ label: formatDateIn(p.date), nav: p.nav }))}
                  series={[{ key: 'nav', name: 'NAV (₹)', color: 'var(--ad-blue)' }]}
                />
              )}
            </>
          )}
          {!loadingDossier && !dossier && (
            <div className="artha-sheet text-sm text-[var(--ad-muted)]">
              Select any scheme from the Fund Screener tab and click &ldquo;Info Dossier&rdquo;.
            </div>
          )}
        </div>
      )}

      {view !== 'info' && (
        <div className="artha-sheet overflow-x-auto">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="artha-mono text-xs text-[var(--ad-muted)]" role="status" aria-live="polite">
              Showing {sortedResults.length} scheme(s)
            </span>
          </div>
          {loading ? (
            <SuspenseLoader label="Loading full unified AMFI & SIF catalog…" />
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <SortableTh label="Code" columnKey="schemeCode" sort={screenerSort} onSort={toggleScreenerSort} className="pr-3" />
                  <SortableTh label="Scheme" columnKey="schemeName" sort={screenerSort} onSort={toggleScreenerSort} className="pr-3" />
                  <SortableTh label="Category" columnKey="category" sort={screenerSort} onSort={toggleScreenerSort} className="pr-3" />
                  <SortableTh label="Latest NAV" columnKey="latestNav" sort={screenerSort} onSort={toggleScreenerSort} align="right" className="pr-3" />
                  <th className="text-right py-2 artha-eyebrow">Actions</th>
                </tr>
              </thead>
              <tbody {...screenerKbNav.tbodyProps}>
                {sortedResults.map((s, idx) => (
                  <tr key={s.schemeCode} {...screenerKbNav.getRowProps(idx)}>
                    <td className="py-2 pr-3 artha-mono text-[var(--ad-muted)]">
                      {s.sifCode ?? `#${s.schemeCode}`}
                    </td>
                    <td className="py-2 pr-3">
                      <p className="font-medium text-[var(--ad-ink)]">{s.schemeName}</p>
                      <p className="artha-mono text-[10px] text-[var(--ad-muted)]">
                        {s.legalAmcName ?? s.amcName ?? '—'} {s.launchDate ? `· Launch ${s.launchDate}` : ''}
                      </p>
                    </td>
                    <td className="py-2 pr-3 text-[var(--ad-graphite)]">
                      {s.segment === 'SIF' && <span className="artha-pill text-[10px] mr-1">SIF</span>}
                      {s.category ?? '—'}
                    </td>
                    <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                      {s.latestNav ? `₹${s.latestNav.toFixed(2)}` : '—'}
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => inspectFundDossier(s)}
                          className="artha-btn-outline text-[11px] px-2.5"
                        >
                          Info Dossier
                        </button>
                        <Link
                          href={buildToolUrl('/quant-lab/backtest', s)}
                          className="artha-btn-outline text-[11px] px-2.5"
                        >
                          Backtest
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

export default function ResearchScreenerPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading Screener…" />}>
      <ScreenerInner />
    </Suspense>
  );
}
