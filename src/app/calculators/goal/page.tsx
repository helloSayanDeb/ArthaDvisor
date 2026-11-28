'use client';

import { useMemo, useState } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { PrintDossierButton } from '@/features/reports';
import { calculateGoalPlan } from '@/lib/finance/calculators';
import { formatInr } from '@/lib/formatters';
import type { GoalPlanInput } from '@/types/finance';

export default function GoalPlannerPage() {
  const [form, setForm] = useState<GoalPlanInput>({
    targetAmountToday: 2500000,
    inflationPct: 6,
    years: 15,
    existingSavings: 200000,
    expectedReturnPct: 12,
    stepUpPct: 10,
  });

  const result = useMemo(() => calculateGoalPlan(form), [form]);

  const chartData = useMemo(
    () =>
      result.schedule.map((row) => ({
        label: `Y${row.year}`,
        invested: Math.round(row.invested),
        corpus: Math.round(row.value),
      })),
    [result.schedule],
  );

  function set(key: keyof GoalPlanInput, v: number) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.6) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">Inflation-Adjusted Goal Planner</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ad-sheet flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Goal Cost Today (₹)</span>
              <NumericInput
                min={10000}
                step={50000}
                value={form.targetAmountToday}
                onValueChange={(v) => set('targetAmountToday', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Existing Savings (₹)</span>
              <NumericInput
                min={0}
                step={10000}
                value={form.existingSavings ?? 0}
                onValueChange={(v) => set('existingSavings', v)}
                className="ad-input"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Inflation (% p.a.)</span>
              <NumericInput
                min={0}
                max={15}
                step={0.5}
                value={form.inflationPct}
                onValueChange={(v) => set('inflationPct', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Years to Goal</span>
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
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Expected Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={form.expectedReturnPct}
                onValueChange={(v) => set('expectedReturnPct', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">SIP Step-Up (% / yr)</span>
              <NumericInput
                min={0}
                max={25}
                step={1}
                value={form.stepUpPct ?? 0}
                onValueChange={(v) => set('stepUpPct', v)}
                className="ad-input"
              />
            </label>
          </div>

          <div className="ad-tile grid grid-cols-2 gap-3 mt-1">
            <div className="col-span-2 border-b border-[var(--ad-rule)] pb-2">
              <p className="ad-eyebrow text-[10px]">Inflation-Adjusted Target ({form.years}Y)</p>
              <p className="ad-num text-2xl font-semibold text-[var(--ad-blue)]">
                {formatInr(result.inflationAdjustedTarget)}
              </p>
              <p className="ad-mono text-[11px] text-[var(--ad-muted)]">
                Net Gap after Existing Savings: {formatInr(result.netTargetGap)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Flat Monthly SIP</p>
              <p className="ad-num text-lg font-semibold">{formatInr(result.requiredMonthlySip)}</p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Step-Up Initial SIP ({form.stepUpPct ?? 0}%)</p>
              <p className="ad-num text-lg font-semibold text-[var(--ad-positive)]">
                {formatInr(result.requiredStepUpInitialSip)}
              </p>
            </div>
            <div className="col-span-2">
              <p className="ad-eyebrow text-[10px] mb-1">Or Lumpsum Required Today</p>
              <p className="ad-num text-base font-semibold">{formatInr(result.requiredLumpsumToday)}</p>
            </div>
          </div>
        </div>

        <BlueprintChartFrame
          title="Goal Corpus Accumulation Path"
          chartType="area"
          csvFilename="arthadvisor-goal-plan.csv"
          data={chartData}
          series={[
            { key: 'invested', name: 'Cumulative Invested', color: 'var(--ad-ink)' },
            { key: 'corpus', name: 'Projected Corpus', color: 'var(--ad-blue)' },
          ]}
        />
      </div>
    </div>
  );
}
