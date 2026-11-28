'use client';

import { useMemo, useState } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintCheckbox } from '@/components/BlueprintCheckbox';
import { NumericInput } from '@/components/NumericInput';
import { PrintDossierButton } from '@/features/reports';
import { calculateStp } from '@/lib/finance/calculators';
import { formatInr } from '@/lib/formatters';
import type { StpInput } from '@/types/finance';

export default function StpPage() {
  const [form, setForm] = useState<StpInput>({
    sourceCorpus: 1000000,
    monthlyTransfer: 25000,
    sourceReturnPct: 6.5,
    targetReturnPct: 12,
    years: 4,
    profitTransferOnly: false,
  });

  const result = useMemo(() => calculateStp(form), [form]);

  const chartData = useMemo(
    () =>
      result.schedule.map((r) => ({
        label: `Y${r.year}`,
        source: Math.round(r.sourceBalance),
        target: Math.round(r.targetBalance),
        combined: Math.round(r.combinedValue),
      })),
    [result],
  );

  function set<K extends keyof StpInput>(key: K, v: StpInput[K]) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.5) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">STP &amp; Profit-Transfer STP Calculator</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ad-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Source Liquid / Debt Corpus (₹)</span>
            <NumericInput
              min={10000}
              step={10000}
              value={form.sourceCorpus}
              onValueChange={(v) => set('sourceCorpus', v)}
              className="ad-input"
            />
          </label>

          <BlueprintCheckbox
            checked={form.profitTransferOnly ?? false}
            onChange={(checked) => set('profitTransferOnly', checked)}
            label="Profit-Transfer STP only (sweep gains above initial corpus)"
          />

          {!form.profitTransferOnly && (
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Monthly Transfer Amount (₹)</span>
              <NumericInput
                min={500}
                step={500}
                value={form.monthlyTransfer}
                onValueChange={(v) => set('monthlyTransfer', v)}
                className="ad-input"
              />
            </label>
          )}

          <div className="grid grid-cols-3 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Source %</span>
              <NumericInput
                min={-10}
                max={15}
                step={0.5}
                value={form.sourceReturnPct}
                onValueChange={(v) => set('sourceReturnPct', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Target %</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={form.targetReturnPct}
                onValueChange={(v) => set('targetReturnPct', v)}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Years</span>
              <NumericInput
                min={1}
                max={30}
                step={1}
                value={form.years}
                onValueChange={(v) => set('years', v)}
                className="ad-input"
              />
            </label>
          </div>

          <div className="ad-tile grid grid-cols-2 gap-3 mt-1">
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Source Remaining</p>
              <p className="ad-num text-xl font-semibold">{formatInr(result.sourceRemaining)}</p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Target Equity Value</p>
              <p className="ad-num text-xl font-semibold text-[var(--ad-blue)]">
                {formatInr(result.targetValue)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Total Transferred</p>
              <p className="ad-num text-base font-semibold">{formatInr(result.totalTransferred)}</p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Combined Value</p>
              <p className="ad-num text-base font-semibold text-[var(--ad-positive)]">
                {formatInr(result.combinedValue)}
              </p>
            </div>
          </div>
        </div>

        <BlueprintChartFrame
          title="Source vs Target Fund Trajectory"
          chartType="line"
          csvFilename="arthadvisor-stp-schedule.csv"
          data={chartData}
          series={[
            { key: 'combined', name: 'Combined Value', color: 'var(--ad-blue)' },
            { key: 'target', name: 'Target Equity', color: 'var(--ad-positive)' },
            { key: 'source', name: 'Source Liquid', color: 'var(--ad-ink)' },
          ]}
        />
      </div>
    </div>
  );
}
