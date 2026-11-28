'use client';

import { useMemo } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { CalculatorToolbar } from '@/components/CalculatorToolbar';
import { NumericInput } from '@/components/NumericInput';
import { ResultFlashWrap } from '@/components/ResultMetricTile';
import { PrintDossierButton } from '@/features/reports';
import { usePersistedForm } from '@/hooks/usePersistedForm';
import { calculateSip } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import type { SipInput } from '@/types/finance';

const DEFAULTS: SipInput = {
  monthlyAmount: 10000,
  annualReturnPct: 12,
  years: 10,
  inflationPct: 6,
};

export default function SipCalculatorPage() {
  const { state: form, setState: setForm, reset, buildShareUrl } = usePersistedForm(
    'ad_calc_sip',
    DEFAULTS,
  );

  const result = useMemo(() => calculateSip(form), [form]);

  const chartData = useMemo(
    () =>
      result.schedule.map((row) => ({
        label: `Y${row.year}`,
        invested: Math.round(row.invested),
        value: Math.round(row.value),
        realValue: Math.round(row.realValue ?? row.value),
      })),
    [result.schedule],
  );

  function set(key: keyof SipInput, value: number) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const shareSummary = `ArthaDvisor SIP (${formatInr(form.monthlyAmount)}/mo × ${form.years}Y @ ${form.annualReturnPct}%): Invested ${formatInr(result.totalInvested)} → Maturity ${formatInr(result.maturityValue)} (Real: ${formatInr(result.realMaturityValue)})`;

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(01.1) // PLANNING CALCULATORS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">SIP Calculator</h1>
        </div>
        <CalculatorToolbar onReset={reset} buildShareUrl={buildShareUrl} shareSummary={shareSummary}>
          <PrintDossierButton />
        </CalculatorToolbar>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="artha-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="artha-eyebrow">Monthly SIP (₹)</span>
            <NumericInput
              min={500}
              step={500}
              value={form.monthlyAmount}
              onValueChange={(v) => set('monthlyAmount', v)}
              className="artha-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Expected Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={form.annualReturnPct}
                onValueChange={(v) => set('annualReturnPct', v)}
                className="artha-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Tenure (Years)</span>
              <NumericInput
                min={1}
                max={50}
                step={1}
                value={form.years}
                onValueChange={(v) => set('years', v)}
                className="artha-input"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="artha-eyebrow">Inflation Assumption (% p.a.)</span>
            <NumericInput
              min={0}
              max={15}
              step={0.5}
              value={form.inflationPct ?? 0}
              onValueChange={(v) => set('inflationPct', v)}
              className="artha-input"
            />
          </label>

          <ResultFlashWrap watchValue={Math.round(result.maturityValue)} className="artha-tile grid grid-cols-2 gap-4 mt-1">
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Total Invested</p>
              <p className="artha-num text-xl font-semibold">{formatInr(result.totalInvested)}</p>
            </div>
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Maturity Value</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(result.maturityValue)}
              </p>
            </div>
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Wealth Gained</p>
              <p className="artha-num text-base font-semibold text-[var(--ad-positive)]">
                {formatInr(result.estimatedReturns)}
              </p>
            </div>
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Real (Inflation-Adj.)</p>
              <p className="artha-num text-base font-semibold">
                {formatInr(result.realMaturityValue)}{' '}
                <span className="artha-mono text-xs text-[var(--ad-muted)]">
                  ({formatPct((result.wealthMultiplier - 1) * 100, 0)})
                </span>
              </p>
            </div>
          </ResultFlashWrap>
        </div>

        <BlueprintChartFrame
          title="SIP Growth & Inflation-Adjusted Value"
          chartType="area"
          csvFilename="arthadvisor-sip-schedule.csv"
          data={chartData}
          series={[
            { key: 'invested', name: 'Invested', color: 'var(--ad-ink)' },
            { key: 'value', name: 'Nominal Value', color: 'var(--ad-blue)' },
            { key: 'realValue', name: 'Real Value (Today ₹)', color: 'var(--ad-positive)' },
          ]}
        />
      </div>
    </div>
  );
}
