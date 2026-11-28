'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { PrintDossierButton } from '@/features/reports';
import { calculateRiskMetrics } from '@/lib/finance/quant';
import { formatDateIn, formatPct } from '@/lib/formatters';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import type { RiskMetricsResult } from '@/types/finance';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

export default function RiskMetricsPage() {
  const searchParams = useSearchParams();
  const { activeScheme, setActiveScheme } = useSchemeContext();

  const urlFund = useMemo<MfSchemeSummary | null>(() => {
    const codeParam = Number(searchParams.get('scheme'));
    const nameParam = searchParams.get('name');
    if (Number.isFinite(codeParam) && codeParam > 0 && nameParam) {
      const { planType, optionType } = classifySchemeName(nameParam);
      return { schemeCode: codeParam, schemeName: nameParam, planType, optionType };
    }
    return null;
  }, [searchParams]);

  const [fundOverride, setFundOverride] = useState<MfSchemeSummary | null | undefined>(undefined);
  const fund = fundOverride !== undefined ? fundOverride : (urlFund ?? activeScheme);
  const [benchmark, setBenchmark] = useState<MfSchemeSummary | null>(null);
  const [riskFreePct, setRiskFreePct] = useState(6.5);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RiskMetricsResult | null>(null);

  async function run() {
    if (!fund) {
      setError('Please select a fund.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const fundRes = await fetch(`/api/mf/${fund.schemeCode}`);
      if (!fundRes.ok) throw new Error(`Failed to fetch fund NAV (${fundRes.status})`);
      const fundJson: MfNavSeriesResponse = await fundRes.json();
      const fundSeries = fundJson.navSeries ?? [];

      let benchSeries: NavPoint[] | undefined;
      if (benchmark) {
        const benchRes = await fetch(`/api/mf/${benchmark.schemeCode}`);
        if (benchRes.ok) {
          const benchJson: MfNavSeriesResponse = await benchRes.json();
          benchSeries = benchJson.navSeries ?? [];
        }
      }

      setResult(calculateRiskMetrics(fundSeries, benchSeries, riskFreePct));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Error');
    } finally {
      setLoading(false);
    }
  }

  const metrics = result
    ? [
        { label: 'Annualized Return', value: formatPct(result.annualizedReturnPct), highlight: true },
        { label: 'Annual Volatility', value: formatPct(result.annualizedVolatilityPct) },
        { label: 'Downside Dev.', value: formatPct(result.downsideDeviationPct) },
        { label: 'Sharpe Ratio', value: result.sharpeRatio.toFixed(2), highlight: true },
        { label: 'Sortino Ratio', value: result.sortinoRatio.toFixed(2) },
        { label: 'Max Drawdown', value: formatPct(result.maxDrawdownPct) },
        { label: 'DD Peak Date', value: formatDateIn(result.maxDrawdownPeakDate) },
        { label: 'DD Trough Date', value: formatDateIn(result.maxDrawdownTroughDate) },
        {
          label: 'Recovery Days',
          value: result.recoveryDays !== null ? `${result.recoveryDays}d` : 'Unrecovered',
        },
        { label: 'Alpha', value: result.alphaPct !== null ? formatPct(result.alphaPct) : '—' },
        { label: 'Beta', value: result.beta !== null ? result.beta.toFixed(2) : '—' },
        { label: 'R²', value: result.rSquared !== null ? result.rSquared.toFixed(3) : '—' },
        { label: 'Up Capture', value: result.upCapturePct !== null ? formatPct(result.upCapturePct, 1) : '—' },
        { label: 'Down Capture', value: result.downCapturePct !== null ? formatPct(result.downCapturePct, 1) : '—' },
      ]
    : [];

  const drawdownChartData = (() => {
    if (!result || result.drawdownSeries.length === 0) return [];
    const step = Math.max(1, Math.floor(result.drawdownSeries.length / 80));
    return result.drawdownSeries
      .filter((_, i) => i % step === 0 || i === result.drawdownSeries.length - 1)
      .map((d) => ({
        label: d.date.slice(0, 7),
        drawdownPct: Number(d.drawdownPct.toFixed(2)),
      }));
  })();

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(02.3) // QUANT LAB</p>
          <h1 className="ad-display text-2xl sm:text-3xl">Risk &amp; Drawdown Metrics</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        <div className="ad-sheet flex flex-col gap-4 lg:col-span-4">
          <div>
            <span className="ad-eyebrow block mb-1.5">Fund</span>
            <SchemeSearchCombobox
              value={fund}
              onChange={(s) => {
                setFundOverride(s);
                setActiveScheme(s);
              }}
              placeholder="Search fund…"
            />
          </div>
          <div>
            <span className="ad-eyebrow block mb-1.5">
              Benchmark Index Fund <span className="lowercase text-[var(--ad-muted)]">(optional)</span>
            </span>
            <SchemeSearchCombobox
              value={benchmark}
              onChange={setBenchmark}
              placeholder="e.g. UTI Nifty 50 Index…"
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="ad-eyebrow">Risk-Free T-Bill Rate (% p.a.)</span>
            <NumericInput
              min={0}
              max={15}
              step={0.25}
              value={riskFreePct}
              onValueChange={setRiskFreePct}
              className="ad-input"
            />
          </label>
          <button type="button" onClick={run} disabled={loading || !fund} className="ad-btn">
            {loading ? 'Calculating…' : 'Calculate Risk Ratios'}
          </button>
          {!benchmark && (
            <p className="text-xs text-[var(--ad-muted)]">
              Select a benchmark scheme to unlock Alpha, Beta, R², and Up/Down Capture ratios.
            </p>
          )}
          {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
        </div>

        <div className="lg:col-span-8 flex flex-col gap-5">
          {result && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {metrics.map((m) => (
                  <div key={m.label} className="ad-sheet p-3">
                    <p className="ad-eyebrow text-[10px] mb-1">{m.label}</p>
                    <p className={`ad-num text-base font-semibold ${m.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                      {m.value}
                    </p>
                  </div>
                ))}
              </div>

              {drawdownChartData.length > 0 && (
                <BlueprintChartFrame
                  title={`Underwater Drawdown Curve — ${fund?.schemeName ?? ''}`}
                  chartType="area"
                  yAxisFormat="pct"
                  csvFilename="arthadvisor-drawdown-series.csv"
                  data={drawdownChartData}
                  series={[{ key: 'drawdownPct', name: 'Drawdown %', color: 'var(--ad-critical)' }]}
                />
              )}
            </>
          )}

          {!result && !loading && (
            <div className="ad-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Select a fund and click &ldquo;Calculate Risk Ratios&rdquo;</p>
            </div>
          )}
          {loading && (
            <div className="ad-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Fetching NAV data and computing drawdown &amp; risk ratios…</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
