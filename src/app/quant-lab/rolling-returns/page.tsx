'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, Pin } from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { MetricTooltip } from '@/components/MetricTooltip';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { Reicon } from '@/components/icons/Reicon';
import { PrintDossierButton } from '@/features/reports';
import { useComparisonTray } from '@/lib/comparisonContext';
import { calculateRollingReturns } from '@/lib/finance/quant';
import { formatPct } from '@/lib/formatters';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import type { RollingReturnsResult } from '@/types/finance';
import type { MfNavSeriesResponse, MfSchemeSummary } from '@/types/mf';

const WINDOW_OPTIONS = [
  { label: '1Y', years: 1 },
  { label: '3Y', years: 3 },
  { label: '5Y', years: 5 },
  { label: '7Y', years: 7 },
  { label: '10Y', years: 10 },
];

export default function RollingReturnsPage() {
  const searchParams = useSearchParams();
  const { activeScheme, setActiveScheme } = useSchemeContext();
  const { pinItem, setIsOpen: setCompareOpen } = useComparisonTray();
  const [justPinned, setJustPinned] = useState(false);

  const urlScheme = useMemo<MfSchemeSummary | null>(() => {
    const codeParam = Number(searchParams.get('scheme'));
    const nameParam = searchParams.get('name');
    if (Number.isFinite(codeParam) && codeParam > 0 && nameParam) {
      const { planType, optionType } = classifySchemeName(nameParam);
      return { schemeCode: codeParam, schemeName: nameParam, planType, optionType };
    }
    return null;
  }, [searchParams]);

  const [schemeOverride, setSchemeOverride] = useState<MfSchemeSummary | null | undefined>(undefined);
  const scheme = schemeOverride !== undefined ? schemeOverride : (activeScheme ?? urlScheme);
  const [peerScheme, setPeerScheme] = useState<MfSchemeSummary | null>(null);
  const [windowYears, setWindowYears] = useState(3);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RollingReturnsResult | null>(null);
  const [peerResult, setPeerResult] = useState<RollingReturnsResult | null>(null);

  async function run() {
    if (!scheme) {
      setError('Please select a primary scheme.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    setPeerResult(null);
    try {
      const res = await fetch(`/api/mf/${scheme.schemeCode}`);
      if (!res.ok) throw new Error(`Failed to fetch NAV (${res.status})`);
      const json: MfNavSeriesResponse = await res.json();
      setResult(calculateRollingReturns(json.navSeries ?? [], windowYears));

      if (peerScheme) {
        const peerRes = await fetch(`/api/mf/${peerScheme.schemeCode}`);
        if (peerRes.ok) {
          const peerJson: MfNavSeriesResponse = await peerRes.json();
          setPeerResult(calculateRollingReturns(peerJson.navSeries ?? [], windowYears));
        }
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error computing rolling returns');
    } finally {
      setLoading(false);
    }
  }

  const histogramData =
    result?.histogram.map((b, idx) => ({
      label: b.label,
      primaryPct: Number(b.sharePct.toFixed(2)),
      ...(peerResult?.histogram[idx]
        ? { peerPct: Number(peerResult.histogram[idx].sharePct.toFixed(2)) }
        : {}),
    })) ?? [];

  const rollingSeriesData = (() => {
    if (!result || result.observations.length === 0) return [];
    const peerExactMap = new Map<string, number>();
    const peerMonthMap = new Map<string, number>();
    for (const obs of peerResult?.observations ?? []) {
      peerExactMap.set(obs.endDate, obs.cagrPct);
      peerMonthMap.set(obs.endDate.slice(0, 7), obs.cagrPct);
    }
    const step = Math.max(1, Math.floor(result.observations.length / 70));
    return result.observations
      .filter((_, i) => i % step === 0 || i === result.observations.length - 1)
      .map((obs) => {
        const ym = obs.endDate.slice(0, 7);
        const peerVal = peerExactMap.get(obs.endDate) ?? peerMonthMap.get(ym);
        return {
          label: obs.endDate,
          primary: Number(obs.cagrPct.toFixed(2)),
          ...(peerVal !== undefined ? { peer: Number(peerVal.toFixed(2)) } : {}),
        };
      });
  })();

  function handlePinRolling() {
    if (!result || !scheme || result.totalObservations === 0) return;
    pinItem({
      id: `rr-${scheme.schemeCode}-${windowYears}y`,
      source: 'rolling',
      title: scheme.schemeName,
      subtitle: `${windowYears}Y Rolling Returns`,
      schemeCode: scheme.schemeCode,
      metrics: [
        { label: 'Mean CAGR', value: formatPct(result.meanPct) },
        { label: 'Median CAGR', value: formatPct(result.medianPct) },
        { label: 'Min CAGR', value: formatPct(result.minPct) },
        { label: 'Max CAGR', value: formatPct(result.maxPct) },
        { label: 'Std Dev', value: formatPct(result.stdDevPct) },
        { label: '% ≥ 12%', value: formatPct(result.above12Pct) },
        { label: '% Negative', value: formatPct(result.negativePct) },
      ],
      pinnedAt: new Date().toISOString(),
    });
    setJustPinned(true);
    setCompareOpen(true);
    setTimeout(() => setJustPinned(false), 1800);
  }

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(02.2) // QUANT LAB</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Rolling Returns Analyzer</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 artha-no-print">
          {result && result.totalObservations > 0 && scheme && (
            <button type="button" onClick={handlePinRolling} className="artha-btn-outline text-xs">
              <Reicon icon={justPinned ? Check : Pin} size={14} />
              <span>{justPinned ? 'Pinned' : 'Pin to Compare'}</span>
            </button>
          )}
          <PrintDossierButton />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <div className="artha-sheet flex flex-col gap-4 lg:col-span-4">
          <div>
            <span className="artha-eyebrow block mb-1.5">Primary Fund</span>
            <SchemeSearchCombobox
              value={scheme}
              onChange={(s) => {
                setSchemeOverride(s);
                setActiveScheme(s);
              }}
            />
          </div>
          <div>
            <span className="artha-eyebrow block mb-1.5">
              Compare vs Benchmark / Peer <span className="lowercase text-[var(--ad-muted)]">(optional)</span>
            </span>
            <SchemeSearchCombobox
              value={peerScheme}
              onChange={setPeerScheme}
              placeholder="Search index fund or peer…"
            />
          </div>
          <div>
            <span className="artha-eyebrow block mb-2">Rolling Window</span>
            <div className="flex gap-2 flex-wrap">
              {WINDOW_OPTIONS.map((w) => (
                <button
                  key={w.years}
                  type="button"
                  aria-pressed={windowYears === w.years}
                  onClick={() => setWindowYears(w.years)}
                  className="artha-chip text-xs"
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>
          <button type="button" onClick={run} disabled={loading || !scheme} className="artha-btn">
            {loading ? 'Calculating…' : 'Calculate Rolling Returns'}
          </button>
          {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
        </div>

        <div className="lg:col-span-8 flex flex-col gap-5">
          {result && result.totalObservations === 0 && (
            <div className="artha-sheet text-sm text-[var(--ad-warning)]">
              This scheme does not yet have {windowYears} years of NAV history. Try a shorter window (1Y or 3Y).
            </div>
          )}

          {result && result.totalObservations > 0 && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  { label: 'Observations', value: String(result.totalObservations) },
                  { label: 'Min CAGR', value: formatPct(result.minPct) },
                  {
                    label: 'Mean CAGR',
                    value: formatPct(result.meanPct),
                    highlight: true,
                    tip: 'Average annualized return across every rolling N-year window.',
                  },
                  {
                    label: 'Median CAGR',
                    value: formatPct(result.medianPct),
                    highlight: true,
                    tip: 'Middle rolling CAGR — less skewed by extreme bull/bear start dates.',
                  },
                  { label: 'Max CAGR', value: formatPct(result.maxPct) },
                  {
                    label: 'Std Dev',
                    value: formatPct(result.stdDevPct),
                    tip: 'Dispersion of rolling returns around the mean; lower implies steadier consistency.',
                  },
                  { label: '% Negative', value: formatPct(result.negativePct) },
                  { label: '% ≥ 8%', value: formatPct(result.above8Pct) },
                  { label: '% ≥ 12%', value: formatPct(result.above12Pct) },
                  { label: '% ≥ 15%', value: formatPct(result.above15Pct) },
                ].map((c) => (
                  <div key={c.label} className="artha-sheet p-3">
                    <p className="artha-eyebrow text-[10px] mb-1 flex items-center gap-1">
                      <span>{c.label}</span>
                      {'tip' in c && c.tip && <MetricTooltip term={c.label} description={c.tip} />}
                    </p>
                    <p className={`artha-num text-base font-semibold ${c.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                      {c.value}
                    </p>
                  </div>
                ))}
              </div>

              {rollingSeriesData.length > 0 && (
                <BlueprintChartFrame
                  title={`${windowYears}Y Rolling CAGR Over Time`}
                  chartType="line"
                  yAxisFormat="pct"
                  csvFilename={`arthadvisor-rolling-${windowYears}y-series.csv`}
                  data={rollingSeriesData}
                  series={[
                    { key: 'primary', name: scheme?.schemeName ?? 'Primary', color: 'var(--ad-blue)' },
                    ...(peerResult && peerResult.totalObservations > 0
                      ? [{ key: 'peer', name: peerScheme?.schemeName ?? 'Comparison', color: 'var(--ad-ink)' }]
                      : []),
                  ]}
                />
              )}

              {histogramData.length > 0 && (
                <BlueprintChartFrame
                  title={`${windowYears}Y Rolling Return Distribution Histogram`}
                  chartType="bar"
                  yAxisFormat="pct"
                  csvFilename={`arthadvisor-rolling-${windowYears}y-histogram.csv`}
                  data={histogramData}
                  series={[
                    { key: 'primaryPct', name: scheme?.schemeName ?? 'Primary Share %', color: 'var(--ad-blue)' },
                    ...(peerResult && peerResult.totalObservations > 0
                      ? [{ key: 'peerPct', name: peerScheme?.schemeName ?? 'Comparison Share %', color: 'var(--ad-ink)' }]
                      : []),
                  ]}
                />
              )}
            </>
          )}

          {!result && !loading && (
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Select a scheme and click &ldquo;Calculate Rolling Returns&rdquo;</p>
            </div>
          )}
          {loading && (
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Computing rolling CAGR windows…</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
