'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Check, Pin } from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintCheckbox } from '@/components/BlueprintCheckbox';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { MetricTooltip } from '@/components/MetricTooltip';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { Reicon } from '@/components/icons/Reicon';
import { PrintDossierButton } from '@/features/reports';
import {
  backtestHistoricalLumpsum,
  backtestHistoricalSip,
  backtestHistoricalStp,
  backtestHistoricalSwp,
  calculatePointToPointReturn,
  calculateTrailingReturns,
  type HistoricalLumpsumBacktestResult,
  type HistoricalSipBacktestResult,
  type HistoricalStpBacktestResult,
  type HistoricalSwpBacktestResult,
} from '@/lib/finance/quant';
import { useComparisonTray } from '@/lib/comparisonContext';
import { formatDateIn, formatInr, formatPct } from '@/lib/formatters';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import type { TrailingReturnSummary } from '@/types/finance';
import type { MfNavSeriesResponse, MfSchemeSummary, NavPoint } from '@/types/mf';

type Tab = 'sip' | 'lumpsum' | 'swp' | 'stp';

type BacktestResult =
  | { tab: 'sip'; data: HistoricalSipBacktestResult }
  | { tab: 'lumpsum'; data: HistoricalLumpsumBacktestResult }
  | { tab: 'swp'; data: HistoricalSwpBacktestResult }
  | { tab: 'stp'; data: HistoricalStpBacktestResult };

export default function BacktestPage() {
  const searchParams = useSearchParams();
  const { activeScheme, setActiveScheme, buildToolUrl } = useSchemeContext();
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

  const rawTab = searchParams.get('tab');
  const initialTab: Tab =
    rawTab === 'lumpsum' || rawTab === 'swp' || rawTab === 'stp' ? rawTab : 'sip';
  const [tab, setTab] = useState<Tab>(initialTab);
  const [schemeOverride, setSchemeOverride] = useState<MfSchemeSummary | null | undefined>(undefined);
  const scheme = schemeOverride !== undefined ? schemeOverride : (activeScheme ?? urlScheme);
  const [targetScheme, setTargetScheme] = useState<MfSchemeSummary | null>(null);
  const [startDate, setStartDate] = useState('2021-06-01');
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState(10000);
  const [monthlySwpOrTransfer, setMonthlySwpOrTransfer] = useState(10000);
  const [stepUp, setStepUp] = useState(0);
  const [profitTransferOnly, setProfitTransferOnly] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [trailing, setTrailing] = useState<TrailingReturnSummary | null>(null);
  const [p2p, setP2p] = useState<ReturnType<typeof calculatePointToPointReturn>>(null);

  async function fetchNavPoints(code: number): Promise<NavPoint[]> {
    const res = await fetch(`/api/mf/${code}`);
    if (!res.ok) throw new Error(`Failed to fetch NAV data for #${code} (${res.status})`);
    const json: MfNavSeriesResponse = await res.json();
    return json.navSeries ?? [];
  }

  async function runBacktest() {
    if (!scheme) {
      setError('Please select a scheme first.');
      return;
    }
    if (tab === 'stp' && !targetScheme) {
      setError('Please select both a Source scheme and a Target scheme for STP.');
      return;
    }
    if (startDate >= endDate) {
      setError('Start date must be strictly earlier than end date.');
      return;
    }
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const series = await fetchNavPoints(scheme.schemeCode);
      setTrailing(calculateTrailingReturns(series));
      setP2p(calculatePointToPointReturn(series, startDate, endDate));

      if (tab === 'sip') {
        const r = backtestHistoricalSip(series, startDate, endDate, amount, stepUp);
        setResult({ tab: 'sip', data: r });
      } else if (tab === 'lumpsum') {
        const r = backtestHistoricalLumpsum(series, startDate, endDate, amount);
        setResult({ tab: 'lumpsum', data: r });
      } else if (tab === 'swp') {
        const r = backtestHistoricalSwp(
          series,
          startDate,
          endDate,
          amount,
          monthlySwpOrTransfer,
          stepUp,
        );
        setResult({ tab: 'swp', data: r });
      } else {
        const targetSeries = await fetchNavPoints(targetScheme!.schemeCode);
        const r = backtestHistoricalStp(
          series,
          targetSeries,
          startDate,
          endDate,
          amount,
          monthlySwpOrTransfer,
          profitTransferOnly,
        );
        setResult({ tab: 'stp', data: r });
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  }

  const chartData = (() => {
    if (!result) return [];
    const step = Math.max(1, Math.floor(result.data.timeline.length / 60));
    if (result.tab === 'sip' || result.tab === 'lumpsum') {
      return result.data.timeline
        .filter((_, i) => i % step === 0 || i === result.data.timeline.length - 1)
        .map((p) => ({
          label: p.date.slice(0, 7),
          invested: Math.round(p.invested),
          value: Math.round(p.marketValue),
        }));
    }
    if (result.tab === 'swp') {
      return result.data.timeline
        .filter((_, i) => i % step === 0 || i === result.data.timeline.length - 1)
        .map((p) => ({
          label: p.date.slice(0, 7),
          value: Math.round(p.portfolioValue),
          withdrawn: Math.round(p.cumulativeWithdrawn),
        }));
    }
    return result.data.timeline
      .filter((_, i) => i % step === 0 || i === result.data.timeline.length - 1)
      .map((p) => ({
        label: p.date.slice(0, 7),
        source: Math.round(p.sourceValue),
        target: Math.round(p.targetValue),
        combined: Math.round(p.combinedValue),
      }));
  })();

  function handlePinBacktest() {
    if (!result || !scheme) return;
    const metrics =
      result.tab === 'sip'
        ? [
            { label: 'Total Invested', value: formatInr(result.data.totalInvested) },
            { label: 'Current Value', value: formatInr(result.data.currentValue) },
            { label: 'XIRR / CAGR', value: formatPct(result.data.xirrPct) },
            { label: 'Abs. Return', value: formatPct(result.data.absoluteReturnPct) },
          ]
        : result.tab === 'lumpsum'
          ? [
              { label: 'Total Invested', value: formatInr(result.data.initialInvestment) },
              { label: 'Current Value', value: formatInr(result.data.currentValue) },
              { label: 'XIRR / CAGR', value: formatPct(result.data.cagrPct) },
              { label: 'Max Drawdown', value: formatPct(result.data.maxDrawdownPct) },
            ]
          : result.tab === 'swp'
            ? [
                { label: 'Total Invested', value: formatInr(result.data.initialInvestment) },
                { label: 'Total Withdrawn', value: formatInr(result.data.totalWithdrawn) },
                { label: 'Closing Value', value: formatInr(result.data.closingValue) },
                { label: 'XIRR / CAGR', value: formatPct(result.data.xirrPct) },
              ]
            : [
                { label: 'Transferred', value: formatInr(result.data.totalTransferred) },
                { label: 'Closing Value', value: formatInr(result.data.combinedClosingValue) },
                { label: 'XIRR / CAGR', value: formatPct(result.data.combinedXirrPct) },
              ];

    pinItem({
      id: `bt-${result.tab}-${scheme.schemeCode}-${startDate}-${endDate}`,
      source: 'backtest',
      title: scheme.schemeName,
      subtitle: `${result.tab.toUpperCase()} (${startDate.slice(0, 4)}–${endDate.slice(0, 4)})`,
      schemeCode: scheme.schemeCode,
      metrics,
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
          <p className="artha-eyebrow mb-1.5">(02.1) // QUANT LAB</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Historical Backtest &amp; Trailing Returns</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 artha-no-print">
          {result && scheme && (
            <button type="button" onClick={handlePinBacktest} className="artha-btn-outline text-xs">
              <Reicon icon={justPinned ? Check : Pin} size={14} />
              <span>{justPinned ? 'Pinned' : 'Pin to Compare'}</span>
            </button>
          )}
          {scheme && (
            <>
              <Link href={buildToolUrl('/quant-lab/rolling-returns', scheme)} className="artha-btn-outline text-xs">
                Rolling Returns
              </Link>
              <Link href={buildToolUrl('/quant-lab/risk-metrics', scheme)} className="artha-btn-outline text-xs">
                Risk Ratios
              </Link>
            </>
          )}
          <PrintDossierButton />
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 mb-6 artha-no-print" role="tablist">
        {(
          [
            { id: 'sip', label: 'SIP Backtest' },
            { id: 'lumpsum', label: 'Lumpsum Backtest' },
            { id: 'swp', label: 'SWP Backtest' },
            { id: 'stp', label: 'STP / Profit-STP' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              setResult(null);
              if (t.id === 'swp' || t.id === 'stp') {
                setAmount(1000000);
                setMonthlySwpOrTransfer(t.id === 'swp' ? 6000 : 25000);
              } else if (t.id === 'lumpsum') {
                setAmount(100000);
              } else {
                setAmount(10000);
              }
            }}
            className={`artha-chip text-xs ${tab === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
        {/* Inputs */}
        <div className="artha-sheet flex flex-col gap-4 lg:col-span-4">
          <div>
            <span className="artha-eyebrow block mb-1.5">
              {tab === 'stp' ? 'Source Scheme (Liquid / Debt)' : 'Scheme'}
            </span>
            <SchemeSearchCombobox
              value={scheme}
              onChange={(s) => {
                setSchemeOverride(s);
                setActiveScheme(s);
              }}
            />
          </div>

          {tab === 'stp' && (
            <div>
              <span className="artha-eyebrow block mb-1.5">Target Scheme (Equity)</span>
              <SchemeSearchCombobox
                value={targetScheme}
                onChange={setTargetScheme}
                placeholder="Search target equity fund…"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <span className="artha-eyebrow">Start Date</span>
              <BlueprintDatePicker
                ariaLabel="Start Date"
                value={startDate}
                onChange={setStartDate}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="artha-eyebrow">End Date</span>
              <BlueprintDatePicker
                ariaLabel="End Date"
                value={endDate}
                onChange={setEndDate}
              />
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="artha-eyebrow">
              {tab === 'sip'
                ? 'Monthly SIP (₹)'
                : tab === 'lumpsum'
                  ? 'Lumpsum Investment (₹)'
                  : 'Initial Corpus (₹)'}
            </span>
            <NumericInput
              min={500}
              step={1000}
              value={amount}
              onValueChange={setAmount}
              className="artha-input"
            />
          </label>

          {(tab === 'swp' || (tab === 'stp' && !profitTransferOnly)) && (
            <label className="flex flex-col gap-1">
              <span className="artha-eyebrow">
                {tab === 'swp' ? 'Monthly Withdrawal (₹)' : 'Monthly Transfer (₹)'}
              </span>
              <NumericInput
                min={500}
                step={500}
                value={monthlySwpOrTransfer}
                onValueChange={setMonthlySwpOrTransfer}
                className="artha-input"
              />
            </label>
          )}

          {tab === 'stp' && (
            <BlueprintCheckbox
              checked={profitTransferOnly}
              onChange={setProfitTransferOnly}
              label="Profit-Transfer STP only (sweep gains above initial corpus)"
            />
          )}

          {(tab === 'sip' || tab === 'swp') && (
            <label className="flex flex-col gap-1">
              <span className="artha-eyebrow">Annual Step-Up %</span>
              <NumericInput
                min={0}
                max={30}
                step={1}
                value={stepUp}
                onValueChange={setStepUp}
                className="artha-input"
              />
            </label>
          )}

          <button
            type="button"
            onClick={runBacktest}
            disabled={loading || !scheme}
            className="artha-btn mt-1"
          >
            {loading ? 'Fetching Live NAV & Backtesting…' : 'Run Backtest'}
          </button>
          {error && <p className="text-xs text-[var(--ad-critical)]">{error}</p>}
        </div>

        {/* Results */}
        <div className="lg:col-span-8 flex flex-col gap-5">
          {result && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {result.tab === 'sip' &&
                  [
                    { label: 'Total Invested', value: formatInr(result.data.totalInvested) },
                    { label: 'Current Value', value: formatInr(result.data.currentValue), highlight: true },
                    {
                      label: 'XIRR',
                      value: formatPct(result.data.xirrPct),
                      tip: 'Annualized internal rate of return across exact monthly SIP dates.',
                    },
                    { label: 'Abs. Return', value: formatPct(result.data.absoluteReturnPct) },
                  ].map((c) => (
                    <div key={c.label} className="artha-sheet p-3.5">
                      <p className="artha-eyebrow text-[10px] mb-1 flex items-center gap-1">
                        <span>{c.label}</span>
                        {'tip' in c && c.tip && <MetricTooltip term={c.label} description={c.tip} />}
                      </p>
                      <p className={`artha-num text-lg font-semibold ${c.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                        {c.value}
                      </p>
                    </div>
                  ))}

                {result.tab === 'lumpsum' &&
                  [
                    { label: 'Invested', value: formatInr(result.data.initialInvestment) },
                    { label: 'Current Value', value: formatInr(result.data.currentValue), highlight: true },
                    {
                      label: 'CAGR',
                      value: formatPct(result.data.cagrPct),
                      tip: 'Compound Annual Growth Rate over the exact investment period.',
                    },
                    {
                      label: 'Max Drawdown',
                      value: formatPct(result.data.maxDrawdownPct),
                      tip: 'Worst peak-to-trough decline experienced during the selected window.',
                    },
                  ].map((c) => (
                    <div key={c.label} className="artha-sheet p-3.5">
                      <p className="artha-eyebrow text-[10px] mb-1 flex items-center gap-1">
                        <span>{c.label}</span>
                        {'tip' in c && c.tip && <MetricTooltip term={c.label} description={c.tip} />}
                      </p>
                      <p className={`artha-num text-lg font-semibold ${c.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                        {c.value}
                      </p>
                    </div>
                  ))}

                {result.tab === 'swp' &&
                  [
                    { label: 'Initial Corpus', value: formatInr(result.data.initialInvestment) },
                    { label: 'Total Withdrawn', value: formatInr(result.data.totalWithdrawn), highlight: true },
                    { label: 'Closing Value', value: formatInr(result.data.closingValue) },
                    {
                      label: 'Depleted',
                      value: result.data.depletedDate ? formatDateIn(result.data.depletedDate) : 'Sustained',
                    },
                  ].map((c) => (
                    <div key={c.label} className="artha-sheet p-3.5">
                      <p className="artha-eyebrow text-[10px] mb-1">{c.label}</p>
                      <p className={`artha-num text-lg font-semibold ${c.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                        {c.value}
                      </p>
                    </div>
                  ))}

                {result.tab === 'stp' &&
                  [
                    { label: 'Transferred', value: formatInr(result.data.totalTransferred) },
                    { label: 'Combined Value', value: formatInr(result.data.combinedClosingValue), highlight: true },
                    { label: 'Source Closing', value: formatInr(result.data.sourceClosingValue) },
                    { label: 'Combined XIRR', value: formatPct(result.data.combinedXirrPct) },
                  ].map((c) => (
                    <div key={c.label} className="artha-sheet p-3.5">
                      <p className="artha-eyebrow text-[10px] mb-1">{c.label}</p>
                      <p className={`artha-num text-lg font-semibold ${c.highlight ? 'text-[var(--ad-blue)]' : ''}`}>
                        {c.value}
                      </p>
                    </div>
                  ))}
              </div>

              {chartData.length > 0 ? (
                <BlueprintChartFrame
                  title={`${tab.toUpperCase()} Backtest — ${scheme?.schemeName ?? ''}`}
                  chartType="area"
                  csvFilename={`arthadvisor-${tab}-backtest.csv`}
                  data={chartData}
                  series={
                    tab === 'swp'
                      ? [
                          { key: 'value', name: 'Portfolio Value', color: 'var(--ad-blue)' },
                          { key: 'withdrawn', name: 'Cumulative Withdrawn', color: 'var(--ad-positive)' },
                        ]
                      : tab === 'stp'
                        ? [
                            { key: 'combined', name: 'Combined Value', color: 'var(--ad-blue)' },
                            { key: 'target', name: 'Target Equity Value', color: 'var(--ad-positive)' },
                            { key: 'source', name: 'Source Value', color: 'var(--ad-ink)' },
                          ]
                        : [
                            { key: 'invested', name: 'Invested', color: 'var(--ad-ink)' },
                            { key: 'value', name: 'Market Value', color: 'var(--ad-blue)' },
                          ]
                  }
                />
              ) : (
                <div className="artha-sheet text-sm text-[var(--ad-warning)]">
                  No overlapping NAV points were found inside {formatDateIn(startDate)} →{' '}
                  {formatDateIn(endDate)}.
                  {trailing?.startDate && trailing?.endDate
                    ? ` Available scheme NAV history spans ${formatDateIn(trailing.startDate)} → ${formatDateIn(trailing.endDate)}.`
                    : ''}
                </div>
              )}

              {trailing && (
                <div className="artha-sheet">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <p className="artha-eyebrow">TRAILING &amp; POINT-TO-POINT RETURNS ({scheme?.schemeName})</p>
                    <span className="artha-mono text-[11px] text-[var(--ad-muted)]">
                      Latest NAV ₹{trailing.latestNav.toFixed(2)} ({formatDateIn(trailing.endDate)})
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-center">
                    {[
                      ['1M', trailing.return1M],
                      ['3M', trailing.return3M],
                      ['6M', trailing.return6M],
                      ['1Y', trailing.return1Y],
                      ['3Y', trailing.return3Y],
                      ['5Y', trailing.return5Y],
                      ['10Y', trailing.return10Y],
                      ['Inception', trailing.returnInception],
                    ].map(([label, val]) => (
                      <div key={String(label)} className="artha-tile p-2">
                        <p className="artha-mono text-[10px] text-[var(--ad-muted)]">{label}</p>
                        <p className="artha-num text-xs font-semibold mt-0.5">
                          {formatPct(val as number | null, 1)}
                        </p>
                      </div>
                    ))}
                  </div>
                  {p2p && (
                    <p className="artha-mono text-[11px] text-[var(--ad-graphite)] mt-3">
                      Selected Range ({formatDateIn(p2p.startNav.date)} → {formatDateIn(p2p.endNav.date)},{' '}
                      {p2p.days}d): Abs <strong>{formatPct(p2p.absolutePct)}</strong> · CAGR{' '}
                      <strong className="text-[var(--ad-blue)]">{formatPct(p2p.cagrPct)}</strong>
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {!result && !loading && (
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Select a scheme and click &ldquo;Run Backtest&rdquo;</p>
            </div>
          )}
          {loading && (
            <div className="artha-sheet flex items-center justify-center min-h-[240px] text-[var(--ad-muted)]">
              <p className="text-sm">Fetching live NAV history and computing backtest…</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
