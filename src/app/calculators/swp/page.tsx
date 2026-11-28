'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { PrintDossierButton } from '@/features/reports';
import { calculateSwp } from '@/lib/finance/calculators';
import { formatInr } from '@/lib/formatters';
import type { SwpInput } from '@/types/finance';

export default function SwpPage() {
  const [form, setForm] = useState<SwpInput>({
    initialCorpus: 2500000,
    monthlyWithdrawal: 15000,
    annualReturnPct: 10,
    years: 15,
    annualStepUpPct: 5,
  });

  const result = useMemo(() => calculateSwp(form), [form]);

  const chartData = useMemo(
    () =>
      result.schedule.map((r) => ({
        label: `Y${r.year}`,
        balance: Math.round(r.value),
        withdrawn: Math.round(r.withdrawn ?? 0),
      })),
    [result],
  );

  function set(key: keyof SwpInput, v: number) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.4) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">SWP Calculator</h1>
        </div>
        <div className="flex items-center gap-2 ad-no-print">
          <Link href="/swp-simulator" className="ad-btn-outline text-xs">
            Full Tax-Aware Multi-Bucket SWP Simulator →
          </Link>
          <PrintDossierButton />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ad-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Starting Corpus (₹)</span>
            <NumericInput
              min={10000}
              step={50000}
              value={form.initialCorpus}
              onValueChange={(v) => set('initialCorpus', v)}
              className="ad-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Monthly Withdrawal (₹)</span>
              <NumericInput
                min={500}
                step={500}
                value={form.monthlyWithdrawal}
                onValueChange={(v) => set('monthlyWithdrawal', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Annual Step-Up (% / yr)</span>
              <NumericInput
                min={0}
                max={20}
                step={0.5}
                value={form.annualStepUpPct ?? 0}
                onValueChange={(v) => set('annualStepUpPct', v)}
                className="ad-input"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Portfolio Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={25}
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

          <div className="ad-tile grid grid-cols-2 gap-3 mt-1">
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Starting Corpus</p>
              <p className="ad-num text-xl font-semibold">{formatInr(result.initialCorpus)}</p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Total Withdrawn</p>
              <p className="ad-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(result.totalWithdrawn)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Ending Balance</p>
              <p
                className={`ad-num text-base font-semibold ${
                  result.finalBalance <= 0 ? 'text-[var(--ad-critical)]' : 'text-[var(--ad-positive)]'
                }`}
              >
                {formatInr(Math.max(0, result.finalBalance))}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Corpus Longevity</p>
              <p className="ad-num text-base font-semibold">
                {result.depletedYear
                  ? `Depleted Y${result.depletedYear} M${result.depletedMonth}`
                  : 'Sustainable'}
              </p>
            </div>
          </div>
        </div>

        <BlueprintChartFrame
          title="Remaining Balance & Yearly Withdrawal"
          chartType="area"
          csvFilename="arthadvisor-swp-schedule.csv"
          data={chartData}
          series={[
            { key: 'balance', name: 'Remaining Balance', color: 'var(--ad-blue)' },
            { key: 'withdrawn', name: 'Annual Withdrawal', color: 'var(--ad-warning)' },
          ]}
        />
      </div>
    </div>
  );
}
