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

interface StepUpFormState {
  monthlyAmount: number;
  annualReturnPct: number;
  years: number;
  stepMode: 'pct' | 'fixed';
  stepUpPct: number;
  stepUpFixedInr: number;
}

const DEFAULTS: StepUpFormState = {
  monthlyAmount: 10000,
  annualReturnPct: 12,
  years: 10,
  stepMode: 'pct',
  stepUpPct: 10,
  stepUpFixedInr: 2000,
};

export default function StepUpSipPage() {
  const { state: form, setState: setForm, reset, buildShareUrl } = usePersistedForm(
    'ad_calc_step_up_sip',
    DEFAULTS,
  );

  const result = useMemo(
    () =>
      calculateSip({
        monthlyAmount: form.monthlyAmount,
        annualReturnPct: form.annualReturnPct,
        years: form.years,
        ...(form.stepMode === 'pct'
          ? { stepUpPct: form.stepUpPct }
          : { stepUpFixedInr: form.stepUpFixedInr }),
      }),
    [form],
  );

  const flatResult = useMemo(
    () =>
      calculateSip({
        monthlyAmount: form.monthlyAmount,
        annualReturnPct: form.annualReturnPct,
        years: form.years,
      }),
    [form.monthlyAmount, form.annualReturnPct, form.years],
  );

  const chartData = useMemo(
    () =>
      result.schedule.map((row, idx) => ({
        label: `Y${row.year}`,
        stepUp: Math.round(row.value),
        flat: Math.round(flatResult.schedule[idx]?.value ?? 0),
        invested: Math.round(row.invested),
      })),
    [result.schedule, flatResult.schedule],
  );

  function set<K extends keyof StepUpFormState>(key: K, val: StepUpFormState[K]) {
    setForm((f) => ({ ...f, [key]: val }));
  }

  const shareSummary = `ArthaDvisor Step-Up SIP: Invested ${formatInr(result.totalInvested)} → Maturity ${formatInr(result.maturityValue)} (Step-Up Advantage: +${formatInr(result.maturityValue - flatResult.maturityValue)})`;

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(01.2) // PLANNING CALCULATORS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Step-Up SIP Calculator</h1>
        </div>
        <CalculatorToolbar onReset={reset} buildShareUrl={buildShareUrl} shareSummary={shareSummary}>
          <PrintDossierButton />
        </CalculatorToolbar>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="artha-sheet flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={form.stepMode === 'pct'}
              onClick={() => set('stepMode', 'pct')}
              className="artha-chip text-xs"
            >
              % Annual Step-Up
            </button>
            <button
              type="button"
              aria-pressed={form.stepMode === 'fixed'}
              onClick={() => set('stepMode', 'fixed')}
              className="artha-chip text-xs"
            >
              Fixed ₹ Annual Increment
            </button>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="artha-eyebrow">Starting Monthly SIP (₹)</span>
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

          {form.stepMode === 'pct' ? (
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Annual Step-Up (% / yr)</span>
              <NumericInput
                min={0}
                max={50}
                step={1}
                value={form.stepUpPct}
                onValueChange={(v) => set('stepUpPct', v)}
                className="artha-input"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Annual Fixed Top-Up (₹ / mo each year)</span>
              <NumericInput
                min={0}
                step={500}
                value={form.stepUpFixedInr}
                onValueChange={(v) => set('stepUpFixedInr', v)}
                className="artha-input"
              />
            </label>
          )}

          <ResultFlashWrap watchValue={Math.round(result.maturityValue)} className="artha-tile grid grid-cols-2 gap-3 mt-1">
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
              <p className="artha-eyebrow text-[10px] mb-1">Step-Up Advantage</p>
              <p className="artha-num text-base font-semibold text-[var(--ad-positive)]">
                +{formatInr(result.maturityValue - flatResult.maturityValue)}
              </p>
            </div>
            <div>
              <p className="artha-eyebrow text-[10px] mb-1">Absolute Gain</p>
              <p className="artha-num text-base font-semibold">
                {formatPct(
                  result.totalInvested > 0
                    ? ((result.maturityValue - result.totalInvested) / result.totalInvested) * 100
                    : 0,
                )}
              </p>
            </div>
          </ResultFlashWrap>
        </div>

        <BlueprintChartFrame
          title="Step-Up vs Flat SIP"
          chartType="line"
          csvFilename="arthadvisor-step-up-sip.csv"
          data={chartData}
          series={[
            { key: 'stepUp', name: 'Step-Up SIP', color: 'var(--ad-blue)' },
            { key: 'flat', name: 'Flat SIP', color: 'var(--ad-ink)' },
            { key: 'invested', name: 'Invested', color: 'var(--ad-muted)' },
          ]}
        />
      </div>
    </div>
  );
}
