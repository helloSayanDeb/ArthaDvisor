'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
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

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(05.6) // FULL AMFI UNIVERSE SCREENER</p>
          <h1 className="ad-display text-2xl sm:text-3xl">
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
            className={`ad-chip text-xs ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view !== 'info' && (
        <div className="ad-sheet flex flex-col gap-3 mb-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadScreener();
              }}
              placeholder="Search ANY fund, Jio, SIF, ISIN, AMC…"
              className="ad-input text-xs"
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
              <button type="button" onClick={loadScreener} className="ad-btn text-xs flex-1">
                Search Catalog
              </button>
              <CsvExportButton
                filename="arthadvisor-fund-screener.csv"
                rows={results.map((r) => ({ ...r }))}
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
                className="ad-chip text-xs"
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
                className="ad-chip text-xs"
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
                className="ad-chip text-xs"
              >
                {o === 'all' ? 'All Opt' : o}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={activeOnly}
              onClick={() => setActiveOnly((v) => !v)}
              className="ad-chip text-xs ml-auto"
            >
              {activeOnly ? 'Active AMFI Only' : 'Include Legacy'}
            </button>
          </div>
        </div>
      )}

      {(view === 'volatility' || view === 'downside' || view === 'sharpe') && (
        <div className="ad-sheet flex flex-col gap-4 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--ad-graphite)]">
              Computes live Std Dev, Downside Deviation, Sharpe &amp; Sortino ratios for the top 15 schemes matching your current Screener filter.
            </p>
            <button
              type="button"
              onClick={() => rankScreenerMetrics(view)}
              disabled={rankingLoading || results.length === 0}
              className="ad-btn text-xs"
            >
              {rankingLoading ? 'Computing Risk Rankings…' : `Run ${view.toUpperCase()} Ranking`}
            </button>
          </div>

          {ranked.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2 pr-3 ad-eyebrow">#</th>
                    <th className="text-left py-2 pr-3 ad-eyebrow">Scheme</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">1Y</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">3Y CAGR</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">Std Dev</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">Downside Dev</th>
                    <th className="text-right py-2 pr-3 ad-eyebrow">Sharpe</th>
                    <th className="text-right py-2 ad-eyebrow">MaxDD</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((r, i) => (
                    <tr key={r.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                      <td className="py-2 pr-3 ad-mono text-[var(--ad-muted)]">{i + 1}</td>
                      <td className="py-2 pr-3 font-medium">{r.schemeName}</td>
                      <td className="py-2 pr-3 text-right ad-num">{formatPct(r.return1Y, 1)}</td>
                      <td className="py-2 pr-3 text-right ad-num">{formatPct(r.return3Y, 1)}</td>
                      <td className="py-2 pr-3 text-right ad-num font-semibold text-[var(--ad-warning)]">
                        {formatPct(r.volatility, 2)}
                      </td>
                      <td className="py-2 pr-3 text-right ad-num">{formatPct(r.downside, 2)}</td>
                      <td className="py-2 pr-3 text-right ad-num font-semibold text-[var(--ad-blue)]">
                        {r.sharpeRatio.toFixed(2)}
                      </td>
                      <td className="py-2 text-right ad-num">{formatPct(r.maxDrawdownPct, 1)}</td>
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
              <div className="ad-sheet grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-3 border-b border-[var(--ad-rule)] pb-3">
                  <p className="ad-eyebrow text-[10px]">
                    {dossier.meta.fund_house} · {dossier.meta.sif_code ?? `#${dossier.meta.scheme_code}`}
                  </p>
                  <h2 className="text-xl font-semibold mt-1">{dossier.meta.scheme_name}</h2>
                </div>
                <div className="ad-tile">
                  <p className="ad-eyebrow text-[10px]">CATEGORY</p>
                  <p className="text-sm font-medium mt-1">{dossier.meta.scheme_category}</p>
                </div>
                <div className="ad-tile">
                  <p className="ad-eyebrow text-[10px]">ISIN GROWTH / IDCW</p>
                  <p className="ad-mono text-xs mt-1">{dossier.meta.isin_growth ?? '—'}</p>
                </div>
                <div className="ad-tile">
                  <p className="ad-eyebrow text-[10px]">LAUNCH DATE / MIN AMOUNT</p>
                  <p className="ad-mono text-xs mt-1">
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
            <div className="ad-sheet text-sm text-[var(--ad-muted)]">
              Select any scheme from the Fund Screener tab and click &ldquo;Info Dossier&rdquo;.
            </div>
          )}
        </div>
      )}

      {view !== 'info' && (
        <div className="ad-sheet overflow-x-auto">
          {loading ? (
            <SuspenseLoader label="Loading full unified AMFI & SIF catalog…" />
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-3 ad-eyebrow">Code</th>
                  <th className="text-left py-2 pr-3 ad-eyebrow">Scheme</th>
                  <th className="text-left py-2 pr-3 ad-eyebrow">Category</th>
                  <th className="text-right py-2 pr-3 ad-eyebrow">Latest NAV</th>
                  <th className="text-right py-2 ad-eyebrow">Actions</th>
                </tr>
              </thead>
              <tbody>
                {results.map((s) => (
                  <tr key={s.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                    <td className="py-2 pr-3 ad-mono text-[var(--ad-muted)]">
                      {s.sifCode ?? `#${s.schemeCode}`}
                    </td>
                    <td className="py-2 pr-3">
                      <p className="font-medium text-[var(--ad-ink)]">{s.schemeName}</p>
                      <p className="ad-mono text-[10px] text-[var(--ad-muted)]">
                        {s.legalAmcName ?? s.amcName ?? '—'} {s.launchDate ? `· Launch ${s.launchDate}` : ''}
                      </p>
                    </td>
                    <td className="py-2 pr-3 text-[var(--ad-graphite)]">
                      {s.segment === 'SIF' && <span className="ad-pill text-[10px] mr-1">SIF</span>}
                      {s.category ?? '—'}
                    </td>
                    <td className="py-2 pr-3 text-right ad-num font-semibold text-[var(--ad-blue)]">
                      {s.latestNav ? `₹${s.latestNav.toFixed(2)}` : '—'}
                    </td>
                    <td className="py-2 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => inspectFundDossier(s)}
                          className="ad-btn-outline text-[11px] px-2.5"
                        >
                          Info Dossier
                        </button>
                        <Link
                          href={buildToolUrl('/quant-lab/backtest', s)}
                          className="ad-btn-outline text-[11px] px-2.5"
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
