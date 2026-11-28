'use client';

import { useMemo, useState } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { PrintDossierButton } from '@/features/reports';
import { calculateSip } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';

export default function StepUpSipPage() {
  const [monthlyAmount, setMonthlyAmount] = useState(10000);
  const [annualReturnPct, setAnnualReturnPct] = useState(12);
  const [years, setYears] = useState(10);
  const [stepMode, setStepMode] = useState<'pct' | 'fixed'>('pct');
  const [stepUpPct, setStepUpPct] = useState(10);
  const [stepUpFixedInr, setStepUpFixedInr] = useState(2000);

  const result = useMemo(
    () =>
      calculateSip({
        monthlyAmount,
        annualReturnPct,
        years,
        ...(stepMode === 'pct' ? { stepUpPct } : { stepUpFixedInr }),
      }),
    [monthlyAmount, annualReturnPct, years, stepMode, stepUpPct, stepUpFixedInr],
  );

  const flatResult = useMemo(
    () => calculateSip({ monthlyAmount, annualReturnPct, years }),
    [monthlyAmount, annualReturnPct, years],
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

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.2) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">Step-Up SIP Calculator</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ad-sheet flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={stepMode === 'pct'}
              onClick={() => setStepMode('pct')}
              className="ad-chip text-xs"
            >
              % Annual Step-Up
            </button>
            <button
              type="button"
              aria-pressed={stepMode === 'fixed'}
              onClick={() => setStepMode('fixed')}
              className="ad-chip text-xs"
            >
              Fixed ₹ Annual Increment
            </button>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Starting Monthly SIP (₹)</span>
            <NumericInput
              min={500}
              step={500}
              value={monthlyAmount}
              onValueChange={setMonthlyAmount}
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
                value={annualReturnPct}
                onValueChange={setAnnualReturnPct}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Tenure (Years)</span>
              <NumericInput
                min={1}
                max={50}
                step={1}
                value={years}
                onValueChange={setYears}
                className="ad-input"
              />
            </label>
          </div>

          {stepMode === 'pct' ? (
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Annual Step-Up (% / yr)</span>
              <NumericInput
                min={0}
                max={50}
                step={1}
                value={stepUpPct}
                onValueChange={setStepUpPct}
                className="ad-input"
              />
            </label>
          ) : (
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Annual Fixed Top-Up (₹ / mo each year)</span>
              <NumericInput
                min={0}
                step={500}
                value={stepUpFixedInr}
                onValueChange={setStepUpFixedInr}
                className="ad-input"
              />
            </label>
          )}

          <div className="ad-tile grid grid-cols-2 gap-3 mt-1">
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
              <p className="ad-eyebrow text-[10px] mb-1">Step-Up Advantage</p>
              <p className="ad-num text-base font-semibold text-[var(--ad-positive)]">
                +{formatInr(result.maturityValue - flatResult.maturityValue)}
              </p>
            </div>
            <div>
              <p className="ad-eyebrow text-[10px] mb-1">Absolute Gain</p>
              <p className="ad-num text-base font-semibold">
                {formatPct(
                  result.totalInvested > 0
                    ? ((result.maturityValue - result.totalInvested) / result.totalInvested) * 100
                    : 0,
                )}
              </p>
            </div>
          </div>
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
