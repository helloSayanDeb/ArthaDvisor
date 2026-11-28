'use client';

import { useMemo } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { CalculatorToolbar } from '@/components/CalculatorToolbar';
import { NumericInput } from '@/components/NumericInput';
import { ResultFlashWrap } from '@/components/ResultMetricTile';
import { PrintDossierButton } from '@/features/reports';
import { usePersistedForm } from '@/hooks/usePersistedForm';
import { calculateLumpsum } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import type { LumpsumInput } from '@/types/finance';

const DEFAULTS: LumpsumInput = {
  principal: 500000,
  annualReturnPct: 12,
  years: 10,
  inflationPct: 6,
};

export default function LumpsumPage() {
  const { state: form, setState: setForm, reset, buildShareUrl } = usePersistedForm(
    'ad_calc_lumpsum',
    DEFAULTS,
  );

  const result = useMemo(() => calculateLumpsum(form), [form]);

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

  function set(key: keyof LumpsumInput, v: number) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  const shareSummary = `ArthaDvisor Lumpsum (${formatInr(form.principal)} × ${form.years}Y @ ${form.annualReturnPct}%): Maturity ${formatInr(result.maturityValue)} (Real: ${formatInr(result.realMaturityValue)})`;

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(01.3) // PLANNING CALCULATORS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Lumpsum Calculator</h1>
        </div>
        <CalculatorToolbar onReset={reset} buildShareUrl={buildShareUrl} shareSummary={shareSummary}>
          <PrintDossierButton />
        </CalculatorToolbar>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="artha-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="artha-eyebrow">Principal Amount (₹)</span>
            <NumericInput
              min={1000}
              step={5000}
              value={form.principal}
              onValueChange={(v) => set('principal', v)}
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
            <span className="artha-eyebrow">Inflation (% p.a.)</span>
            <NumericInput
              min={0}
              max={15}
              step={0.5}
              value={form.inflationPct ?? 0}
              onValueChange={(v) => set('inflationPct', v)}
              className="artha-input"
            />
          </label>

          <ResultFlashWrap watchValue={Math.round(result.maturityValue)} className="artha-tile grid grid-cols-2 gap-3 mt-1">
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Principal</p>
              <p className="artha-num text-xl font-semibold">{formatInr(result.principal)}</p>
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
              <p className="artha-eyebrow text-[10px] mb-1">Real Value ({formatPct(form.annualReturnPct, 1)} CAGR)</p>
              <p className="artha-num text-base font-semibold">{formatInr(result.realMaturityValue)}</p>
            </div>
          </ResultFlashWrap>
        </div>

        <BlueprintChartFrame
          title="Lumpsum Compounding Trajectory"
          chartType="area"
          csvFilename="arthadvisor-lumpsum.csv"
          data={chartData}
          series={[
            { key: 'invested', name: 'Principal', color: 'var(--ad-ink)' },
            { key: 'value', name: 'Maturity Value', color: 'var(--ad-blue)' },
            { key: 'realValue', name: 'Real Value (Today ₹)', color: 'var(--ad-positive)' },
          ]}
        />
      </div>
    </div>
  );
}
