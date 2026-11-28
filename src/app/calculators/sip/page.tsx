'use client';

import { useMemo, useState } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { PrintDossierButton } from '@/features/reports';
import { calculateSip } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import type { SipInput } from '@/types/finance';

export default function SipCalculatorPage() {
  const [form, setForm] = useState<SipInput>({
    monthlyAmount: 10000,
    annualReturnPct: 12,
    years: 10,
    inflationPct: 6,
  });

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

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.1) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">SIP Calculator</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ad-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Monthly SIP (₹)</span>
            <NumericInput
              min={500}
              step={500}
              value={form.monthlyAmount}
              onValueChange={(v) => set('monthlyAmount', v)}
              className="ad-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Expected Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={form.annualReturnPct}
                onValueChange={(v) => set('annualReturnPct', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Tenure (Years)</span>
              <NumericInput
                min={1}
                max={50}
                step={1}
                value={form.years}
                onValueChange={(v) => set('years', v)}
                className="ad-input"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Inflation Assumption (% p.a.)</span>
            <NumericInput
              min={0}
              max={15}
              step={0.5}
              value={form.inflationPct ?? 0}
              onValueChange={(v) => set('inflationPct', v)}
              className="ad-input"
            />
          </label>

          <div className="ad-tile grid grid-cols-2 gap-4 mt-1">
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Total Invested</p>
              <p className="ad-num text-xl font-semibold">{formatInr(result.totalInvested)}</p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Maturity Value</p>
              <p className="ad-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(result.maturityValue)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Wealth Gained</p>
              <p className="ad-num text-base font-semibold text-[var(--ad-positive)]">
                {formatInr(result.estimatedReturns)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Real (Inflation-Adj.)</p>
              <p className="ad-num text-base font-semibold">
                {formatInr(result.realMaturityValue)}{' '}
                <span className="ad-mono text-xs text-[var(--ad-muted)]">
                  ({formatPct((result.wealthMultiplier - 1) * 100, 0)})
                </span>
              </p>
            </div>
          </div>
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
