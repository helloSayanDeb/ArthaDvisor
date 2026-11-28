'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SortableTh } from '@/components/SortableTh';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { useSortableTable } from '@/hooks/useSortableTable';
import { useTableKeyboardNav } from '@/hooks/useTableKeyboardNav';
import { calculateRiskMetrics, calculateTrailingReturns } from '@/lib/finance/quant';
import { formatPct } from '@/lib/formatters';
import { useSchemeContext } from '@/lib/schemeContext';
import type { AmfiCategoriesResponse, AmfiCategoryScheme, MfNavSeriesResponse } from '@/types/mf';

interface QuartileRankRow {
  schemeCode: number;
  schemeName: string;
  return1Y: number | null;
  return3Y: number | null;
  return5Y: number | null;
  sharpeRatio: number;
  maxDrawdownPct: number;
  quartile: 'Q1' | 'Q2' | 'Q3' | 'Q4';
}

export default function CategoriesPage() {
  const router = useRouter();
  const { buildToolUrl } = useSchemeContext();

  const [data, setData] = useState<AmfiCategoriesResponse | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [planFilter, setPlanFilter] = useState<'all' | 'Direct' | 'Regular'>('Direct');
  const [optionFilter, setOptionFilter] = useState<'all' | 'Growth' | 'IDCW'>('Growth');

  const [rankingLoading, setRankingLoading] = useState(false);
  const [quartileRows, setQuartileRows] = useState<QuartileRankRow[]>([]);
  const [rankError, setRankError] = useState('');

  useEffect(() => {
    fetch('/api/mf/categories')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`AMFI proxy error (${r.status})`))))
      .then((d: AmfiCategoriesResponse) => {
        setData(d);
        if (d.categories.length > 0) {
          const preferred =
            d.categories.find((c) => c.toLowerCase().includes('flexi cap')) ?? d.categories[0];
          setSelectedCategory(preferred);
        }
        setLoading(false);
      })
      .catch((e) => {
        setError(e.message);
        setLoading(false);
      });
  }, []);

  const filteredSchemes: AmfiCategoryScheme[] = useMemo(() => {
    if (!selectedCategory || !data) return [];
    const q = deferredSearch.trim().toLowerCase();
    return (data.schemesByCategory[selectedCategory] ?? []).filter((s) => {
      if (planFilter !== 'all' && s.planType !== planFilter) return false;
      if (optionFilter !== 'all' && s.optionType !== optionFilter) return false;
      if (q && !s.schemeName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [selectedCategory, data, planFilter, optionFilter, deferredSearch]);

  const schemeSortCols = useMemo(
    () => [
      { key: 'schemeName', getValue: (s: AmfiCategoryScheme) => s.schemeName },
      { key: 'planType', getValue: (s: AmfiCategoryScheme) => s.planType },
      { key: 'nav', getValue: (s: AmfiCategoryScheme) => s.nav },
    ],
    [],
  );

  const {
    sortedRows: sortedFilteredSchemes,
    sort: schemeSort,
    toggleSort: toggleSchemeSort,
  } = useSortableTable(filteredSchemes, schemeSortCols);

  const visibleSchemes = useMemo(
    () => sortedFilteredSchemes.slice(0, 80),
    [sortedFilteredSchemes],
  );

  const schemeKbNav = useTableKeyboardNav(visibleSchemes.length, (idx) => {
    const s = visibleSchemes[idx];
    if (!s) return;
    router.push(
      buildToolUrl('/quant-lab/backtest', {
        schemeCode: s.schemeCode,
        schemeName: s.schemeName,
        planType: s.planType,
        optionType: s.optionType,
      }),
    );
  });

  async function computeCategoryQuartiles() {
    if (filteredSchemes.length === 0) return;
    setRankingLoading(true);
    setRankError('');
    setQuartileRows([]);
    try {
      const candidates = filteredSchemes.slice(0, 20);
      const metrics: Array<Omit<QuartileRankRow, 'quartile'> | null> = [];
      for (let i = 0; i < candidates.length; i += 5) {
        const batch = candidates.slice(i, i + 5);
        const batchRes = await Promise.all(
          batch.map(async (s) => {
            try {
              const res = await fetch(`/api/mf/${s.schemeCode}`);
              if (!res.ok) return null;
              const json: MfNavSeriesResponse = await res.json();
              const series = json.navSeries ?? [];
              if (series.length < 30) return null;
              const tr = calculateTrailingReturns(series);
              const risk = calculateRiskMetrics(series);
              return {
                schemeCode: s.schemeCode,
                schemeName: s.schemeName,
                return1Y: tr.return1Y,
                return3Y: tr.return3Y,
                return5Y: tr.return5Y,
                sharpeRatio: risk.sharpeRatio,
                maxDrawdownPct: risk.maxDrawdownPct,
              };
            } catch {
              return null;
            }
          }),
        );
        metrics.push(...batchRes);
      }

      const valid = metrics.filter((m): m is NonNullable<typeof m> => m !== null);
      valid.sort((a, b) => {
        const aHas3Y = a.return3Y !== null;
        const bHas3Y = b.return3Y !== null;
        if (aHas3Y !== bHas3Y) return aHas3Y ? -1 : 1;
        if (aHas3Y && bHas3Y) return b.return3Y! - a.return3Y!;
        return (b.return1Y ?? -999) - (a.return1Y ?? -999);
      });

      const n = valid.length;
      const ranked: QuartileRankRow[] = valid.map((row, idx) => {
        const pct = (idx + 1) / Math.max(1, n);
        const quartile: QuartileRankRow['quartile'] =
          pct <= 0.25 ? 'Q1' : pct <= 0.5 ? 'Q2' : pct <= 0.75 ? 'Q3' : 'Q4';
        return { ...row, quartile };
      });
      setQuartileRows(ranked);
    } catch (e) {
      setRankError(e instanceof Error ? e.message : 'Failed to rank category peers.');
    } finally {
      setRankingLoading(false);
    }
  }

  if (loading) return <SuspenseLoader label="Fetching live AMFI scheme catalog…" />;
  if (error) return <div className="p-6 text-sm text-[var(--ad-critical)]">{error}</div>;
  if (!data) return null;

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <p className="artha-eyebrow mb-1.5">(02.4) // QUANT LAB</p>
      <h1 className="artha-display text-2xl sm:text-3xl mb-2">AMFI Category &amp; Quartile Explorer</h1>
      <p className="text-sm text-[var(--ad-graphite)] mb-6">
        {data.totalSchemes.toLocaleString('en-IN')} live AMFI schemes · {data.categories.length} SEBI categories
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Category sidebar */}
        <div className="artha-sheet lg:col-span-4 overflow-y-auto max-h-[75vh]">
          <p className="artha-eyebrow mb-3">SEBI Categories</p>
          {data.categories.map((cat) => {
            const count = data.schemesByCategory[cat]?.length ?? 0;
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setSearch('');
                  setQuartileRows([]);
                }}
                className={`w-full text-left px-3 min-h-[44px] rounded-md text-xs mb-1 transition-colors flex items-center justify-between ${
                  active
                    ? 'bg-[var(--ad-blue-fill)] text-white font-medium'
                    : 'hover:bg-[var(--ad-tile)] text-[var(--ad-graphite)]'
                }`}
              >
                <span className="line-clamp-1">{cat}</span>
                <span className={`artha-mono ml-2 shrink-0 ${active ? 'text-white/80' : 'text-[var(--ad-muted)]'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right schemes + quartile ranking */}
        <div className="lg:col-span-8 flex flex-col gap-5">
          {selectedCategory && (
            <>
              <div className="artha-sheet flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-medium text-base">{selectedCategory}</h2>
                  <button
                    type="button"
                    onClick={computeCategoryQuartiles}
                    disabled={rankingLoading || filteredSchemes.length === 0}
                    className="artha-btn text-xs"
                  >
                    {rankingLoading ? 'Fetching Peer NAVs…' : 'Rank Top Peers (Q1–Q4 Quartiles)'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'Direct', 'Regular'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={planFilter === p}
                      onClick={() => setPlanFilter(p)}
                      className="artha-chip text-xs"
                    >
                      {p === 'all' ? 'All Plans' : p}
                    </button>
                  ))}
                  {(['all', 'Growth', 'IDCW'] as const).map((o) => (
                    <button
                      key={o}
                      type="button"
                      aria-pressed={optionFilter === o}
                      onClick={() => setOptionFilter(o)}
                      className="artha-chip text-xs"
                    >
                      {o === 'all' ? 'All Opt' : o}
                    </button>
                  ))}
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter schemes…"
                    aria-label="Filter category schemes"
                    className="artha-input text-xs sm:w-56 ml-auto"
                  />
                </div>
                {rankError && <p className="text-xs text-[var(--ad-critical)]">{rankError}</p>}
              </div>

              {quartileRows.length > 0 && (
                <div className="artha-sheet overflow-x-auto">
                  <p className="artha-eyebrow mb-2">LIVE QUARTILE RANKING (SORTED BY 3Y / 1Y CAGR)</p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ad-rule)]">
                        <th className="text-left py-2 pr-3 artha-eyebrow">Quartile</th>
                        <th className="text-left py-2 pr-3 artha-eyebrow">Scheme</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">1Y</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">3Y CAGR</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">5Y CAGR</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Sharpe</th>
                        <th className="text-right py-2 artha-eyebrow">MaxDD</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quartileRows.map((r) => (
                        <tr key={r.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                          <td className="py-2 pr-3">
                            <span
                              className={`artha-pill text-[10px] ${
                                r.quartile === 'Q1'
                                  ? 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)]'
                                  : ''
                              }`}
                            >
                              {r.quartile}
                            </span>
                          </td>
                          <td className="py-2 pr-3 font-medium">{r.schemeName}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return1Y, 1)}</td>
                          <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                            {formatPct(r.return3Y, 1)}
                          </td>
                          <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return5Y, 1)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{r.sharpeRatio.toFixed(2)}</td>
                          <td className="py-2 text-right artha-num">{formatPct(r.maxDrawdownPct, 1)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="artha-sheet overflow-x-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="artha-mono text-xs text-[var(--ad-muted)]" role="status" aria-live="polite">
                    Showing {visibleSchemes.length} of {filteredSchemes.length} matching schemes
                  </span>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      <SortableTh label="Scheme" columnKey="schemeName" sort={schemeSort} onSort={toggleSchemeSort} className="pr-3" />
                      <SortableTh label="Plan" columnKey="planType" sort={schemeSort} onSort={toggleSchemeSort} className="pr-3" />
                      <SortableTh label="Latest NAV" columnKey="nav" sort={schemeSort} onSort={toggleSchemeSort} align="right" className="pr-3" />
                      <th className="text-right py-2 artha-eyebrow">Analyze</th>
                    </tr>
                  </thead>
                  <tbody {...schemeKbNav.tbodyProps}>
                    {visibleSchemes.map((s, idx) => (
                      <tr key={s.schemeCode} {...schemeKbNav.getRowProps(idx)}>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-[var(--ad-ink)] line-clamp-1">{s.schemeName}</p>
                          <p className="artha-mono text-[10px] text-[var(--ad-muted)]">
                            #{s.schemeCode} · {s.amcName}
                          </p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="artha-pill text-[10px]">
                            {s.planType} · {s.optionType}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right artha-num">
                          <div>₹{s.nav.toFixed(2)}</div>
                          <div className="artha-mono text-[10px] text-[var(--ad-muted)]">{s.navDate}</div>
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              href={buildToolUrl('/quant-lab/backtest', {
                                schemeCode: s.schemeCode,
                                schemeName: s.schemeName,
                                planType: s.planType,
                                optionType: s.optionType,
                              })}
                              className="artha-btn-outline text-[11px] px-2.5"
                            >
                              Backtest
                            </Link>
                            <Link
                              href={buildToolUrl('/quant-lab/rolling-returns', {
                                schemeCode: s.schemeCode,
                                schemeName: s.schemeName,
                                planType: s.planType,
                                optionType: s.optionType,
                              })}
                              className="artha-btn-outline text-[11px] px-2.5"
                            >
                              Rolling
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {filteredSchemes.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-sm text-[var(--ad-muted)]">
                          No schemes match these filters
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
