'use client';

import { useMemo } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { CalculatorToolbar } from '@/components/CalculatorToolbar';
import { NumericInput } from '@/components/NumericInput';
import { ResultFlashWrap } from '@/components/ResultMetricTile';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { usePersistedForm } from '@/hooks/usePersistedForm';
import { calculateCostOfDelay } from '@/lib/finance/calculators';
import { formatInr } from '@/lib/formatters';

interface DelayFormState {
  monthly: number;
  returnPct: number;
  tenureYears: number;
}

const DEFAULTS: DelayFormState = {
  monthly: 10000,
  returnPct: 12,
  tenureYears: 20,
};

export default function CostOfDelayPage() {
  const { state: form, setState: setForm, reset, buildShareUrl } = usePersistedForm(
    'ad_calc_cost_of_delay',
    DEFAULTS,
  );

  const results = useMemo(
    () => calculateCostOfDelay(form.monthly, form.returnPct, form.tenureYears),
    [form.monthly, form.returnPct, form.tenureYears],
  );

  const baseMaturity = results[0]?.maturityValue ?? 0;

  const chartData = useMemo(
    () =>
      results.map((r) => ({
        label: r.delayYears === 0 ? 'Start Today' : `${r.delayYears}Y Delay`,
        value: Math.round(r.maturityValue),
        lost: Math.round(r.wealthLost),
      })),
    [results],
  );

  const oneYearLoss = results[1]?.wealthLost ?? 0;
  const shareSummary = `ArthaDvisor Cost of Delay (${formatInr(form.monthly)}/mo × ${form.tenureYears}Y @ ${form.returnPct}%): 1Y delay costs ${formatInr(oneYearLoss)}`;

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(01.9) // PLANNING CALCULATORS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Cost of Delay Calculator</h1>
        </div>
        <CalculatorToolbar onReset={reset} buildShareUrl={buildShareUrl} shareSummary={shareSummary}>
          <CsvExportButton
            filename="arthadvisor-cost-of-delay.csv"
            rows={results.map((r) => ({ ...r }))}
          />
          <PrintDossierButton />
        </CalculatorToolbar>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="artha-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="artha-eyebrow">Monthly SIP (₹)</span>
            <NumericInput
              min={500}
              step={500}
              value={form.monthly}
              onValueChange={(v) => setForm((f) => ({ ...f, monthly: v }))}
              className="artha-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Annual Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={form.returnPct}
                onValueChange={(v) => setForm((f) => ({ ...f, returnPct: v }))}
                className="artha-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Target Horizon (Years)</span>
              <NumericInput
                min={2}
                max={50}
                step={1}
                value={form.tenureYears}
                onValueChange={(v) => setForm((f) => ({ ...f, tenureYears: v }))}
                className="artha-input"
              />
            </label>
          </div>

          <ResultFlashWrap watchValue={Math.round(baseMaturity)} className="artha-tile grid grid-cols-2 gap-3 mt-1">
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Start Today Maturity</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(baseMaturity)}
              </p>
            </div>
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">1-Year Delay Cost</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-critical)]">
                −{formatInr(oneYearLoss)}
              </p>
            </div>
          </ResultFlashWrap>
        </div>

        <BlueprintChartFrame
          title="Maturity Value vs Wealth Lost"
          chartType="bar"
          csvFilename="arthadvisor-cost-of-delay-chart.csv"
          data={chartData}
          series={[
            { key: 'value', name: 'Final Maturity', color: 'var(--ad-blue)' },
            { key: 'lost', name: 'Wealth Lost', color: 'var(--ad-critical)' },
          ]}
        />
      </div>

      <div className="artha-sheet artha-table-scroll overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--ad-rule)]">
              <th className="text-left py-2 pr-4 artha-eyebrow">Delay</th>
              <th className="text-right py-2 pr-4 artha-eyebrow">Total Invested</th>
              <th className="text-right py-2 pr-4 artha-eyebrow">Maturity Value</th>
              <th className="text-right py-2 pr-4 artha-eyebrow">Wealth Lost</th>
              <th className="text-right py-2 artha-eyebrow">Loss %</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const lossPercent = baseMaturity > 0 ? (r.wealthLost / baseMaturity) * 100 : 0;
              return (
                <tr key={r.delayYears} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2.5 pr-4 artha-mono">
                    {r.delayYears === 0 ? 'Start Today' : `${r.delayYears} year(s)`}
                  </td>
                  <td className="py-2.5 pr-4 text-right artha-num">{formatInr(r.invested)}</td>
                  <td className="py-2.5 pr-4 text-right artha-num font-medium">
                    {formatInr(r.maturityValue)}
                  </td>
                  <td className="py-2.5 pr-4 text-right artha-num text-[var(--ad-critical)]">
                    {r.wealthLost > 0 ? `-${formatInr(r.wealthLost)}` : '—'}
                  </td>
                  <td className="py-2.5 text-right artha-num text-[var(--ad-muted)]">
                    {lossPercent > 0 ? `-${lossPercent.toFixed(1)}%` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
