'use client';

import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, Pin } from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { MetricTooltip } from '@/components/MetricTooltip';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { Reicon } from '@/components/icons/Reicon';
import { PrintDossierButton } from '@/features/reports';
import { useComparisonTray } from '@/lib/comparisonContext';
import { calculateRiskMetrics } from '@/lib/finance/quant';
import { formatDateIn, formatPct } from '@/lib/formatters';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import type { RiskMetricsResult } from '@/types/finance';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

export default function RiskMetricsPage() {
  const searchParams = useSearchParams();
  const { activeScheme, setActiveScheme } = useSchemeContext();
  const { pinItem, setIsOpen: setCompareOpen } = useComparisonTray();
  const [justPinned, setJustPinned] = useState(false);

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
  const fund = fundOverride !== undefined ? fundOverride : (activeScheme ?? urlFund);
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
        {
          label: 'Annualized Return',
          value: formatPct(result.annualizedReturnPct),
          highlight: true,
          tip: 'Geometric annualized return across available trading days.',
        },
        {
          label: 'Annual Volatility',
          value: formatPct(result.annualizedVolatilityPct),
          tip: 'Annualized standard deviation of daily returns (sqrt(252) scaling).',
        },
        {
          label: 'Downside Dev.',
          value: formatPct(result.downsideDeviationPct),
          tip: 'Volatility computed only from days returning below the risk-free threshold.',
        },
        {
          label: 'Sharpe Ratio',
          value: result.sharpeRatio.toFixed(2),
          highlight: true,
          tip: 'Excess return per unit of total volatility. >1.0 indicates strong risk-adjusted return.',
        },
        {
          label: 'Sortino Ratio',
          value: result.sortinoRatio.toFixed(2),
          tip: 'Excess return per unit of harmful downside deviation (ignores upside volatility).',
        },
        {
          label: 'Max Drawdown',
          value: formatPct(result.maxDrawdownPct),
          tip: 'Largest peak-to-trough percentage drop in NAV across history.',
        },
        { label: 'DD Peak Date', value: formatDateIn(result.maxDrawdownPeakDate) },
        { label: 'DD Trough Date', value: formatDateIn(result.maxDrawdownTroughDate) },
        {
          label: 'Recovery Days',
          value: result.recoveryDays !== null ? `${result.recoveryDays}d` : 'Unrecovered',
          tip: 'Calendar days from the drawdown trough back to the previous peak NAV.',
        },
        {
          label: 'Alpha',
          value: result.alphaPct !== null ? formatPct(result.alphaPct) : '—',
          tip: 'Annualized Jensen excess return above what Beta predicts relative to the benchmark.',
        },
        {
          label: 'Beta',
          value: result.beta !== null ? result.beta.toFixed(2) : '—',
          tip: 'Sensitivity to benchmark movements. 1.0 moves in lockstep; <1.0 is lower market sensitivity.',
        },
        {
          label: 'R²',
          value: result.rSquared !== null ? result.rSquared.toFixed(3) : '—',
          tip: 'Proportion of fund return variance explained by the selected benchmark (0 to 1).',
        },
        {
          label: 'Up Capture',
          value: result.upCapturePct !== null ? formatPct(result.upCapturePct, 1) : '—',
          tip: 'Percentage of benchmark gains captured during positive benchmark periods.',
        },
        {
          label: 'Down Capture',
          value: result.downCapturePct !== null ? formatPct(result.downCapturePct, 1) : '—',
          tip: 'Percentage of benchmark losses suffered during down periods (<100% means better protection).',
        },
      ]
    : [];

  function handlePinRisk() {
    if (!result || !fund) return;
    pinItem({
      id: `risk-${fund.schemeCode}-${benchmark?.schemeCode ?? 'none'}`,
      source: 'risk',
      title: fund.schemeName,
      subtitle: benchmark ? `Risk vs ${benchmark.schemeName.slice(0, 18)}` : 'Risk Metrics',
      schemeCode: fund.schemeCode,
      metrics: [
        { label: 'XIRR / CAGR', value: formatPct(result.annualizedReturnPct) },
        { label: 'Volatility', value: formatPct(result.annualizedVolatilityPct) },
        { label: 'Sharpe Ratio', value: result.sharpeRatio.toFixed(2) },
        { label: 'Sortino Ratio', value: result.sortinoRatio.toFixed(2) },
        { label: 'Max Drawdown', value: formatPct(result.maxDrawdownPct) },
        ...(result.alphaPct !== null ? [{ label: 'Alpha', value: formatPct(result.alphaPct) }] : []),
        ...(result.beta !== null ? [{ label: 'Beta', value: result.beta.toFixed(2) }] : []),
      ],
      pinnedAt: new Date().toISOString(),
    });
    setJustPinned(true);
    setCompareOpen(true);
    setTimeout(() => setJustPinned(false), 1800);
  }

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
          <p className="artha-eyebrow mb-1.5">(02.3) // QUANT LAB</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Risk &amp; Drawdown Metrics</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 artha-no-print">
          {result && fund && (
            <button type="button" onClick={handlePinRisk} className="artha-btn-outline text-xs">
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
            <span className="artha-eyebrow block mb-1.5">Fund</span>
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
            <span className="artha-eyebrow block mb-1.5">
              Benchmark Index Fund <span className="lowercase text-[var(--ad-muted)]">(optional)</span>
            </span>
            <SchemeSearchCombobox
              value={benchmark}
              onChange={setBenchmark}
              placeholder="e.g. UTI Nifty 50 Index…"
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="artha-eyebrow">Risk-Free T-Bill Rate (% p.a.)</span>
            <NumericInput
              min={0}
              max={15}
              step={0.25}
              value={riskFreePct}
              onValueChange={setRiskFreePct}
              className="artha-input"
            />
          </label>
          <button type="button" onClick={run} disabled={loading || !fund} className="artha-btn">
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
                  <div key={m.label} className="artha-sheet p-3">
                    <p className="artha-eyebrow text-[10px] mb-1 flex items-center gap-1">
                      <span>{m.label}</span>
                      {'tip' in m && m.tip && <MetricTooltip term={m.label} description={m.tip} />}
                    </p>
                    <p className={`artha-num text-base font-semibold ${m.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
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
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Select a fund and click &ldquo;Calculate Risk Ratios&rdquo;</p>
            </div>
          )}
          {loading && (
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Fetching NAV data and computing drawdown &amp; risk ratios…</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
