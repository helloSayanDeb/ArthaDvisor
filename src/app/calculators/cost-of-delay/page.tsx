'use client';

import { useMemo, useState } from 'react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { NumericInput } from '@/components/NumericInput';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { calculateCostOfDelay } from '@/lib/finance/calculators';
import { formatInr } from '@/lib/formatters';

export default function CostOfDelayPage() {
  const [monthly, setMonthly] = useState(10000);
  const [returnPct, setReturnPct] = useState(12);
  const [tenureYears, setTenureYears] = useState(20);

  const results = useMemo(
    () => calculateCostOfDelay(monthly, returnPct, tenureYears),
    [monthly, returnPct, tenureYears],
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

  return (
    <div className="p-5 sm:p-8 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.9) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">Cost of Delay Calculator</h1>
        </div>
        <div className="flex items-center gap-2 ad-no-print">
          <CsvExportButton
            filename="arthadvisor-cost-of-delay.csv"
            rows={results.map((r) => ({ ...r }))}
          />
          <PrintDossierButton />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        <div className="ad-sheet flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Monthly SIP (₹)</span>
            <NumericInput
              min={500}
              step={500}
              value={monthly}
              onValueChange={setMonthly}
              className="ad-input"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Annual Return (% p.a.)</span>
              <NumericInput
                min={0}
                max={30}
                step={0.5}
                value={returnPct}
                onValueChange={setReturnPct}
                className="ad-input"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="ad-eyebrow">Target Horizon (Years)</span>
              <NumericInput
                min={2}
                max={50}
                step={1}
                value={tenureYears}
                onValueChange={setTenureYears}
                className="ad-input"
              />
            </label>
          </div>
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

      <div className="ad-sheet overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--ad-rule)]">
              <th className="text-left py-2 pr-4 ad-eyebrow">Delay</th>
              <th className="text-right py-2 pr-4 ad-eyebrow">Total Invested</th>
              <th className="text-right py-2 pr-4 ad-eyebrow">Maturity Value</th>
              <th className="text-right py-2 pr-4 ad-eyebrow">Wealth Lost</th>
              <th className="text-right py-2 ad-eyebrow">Loss %</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const lossPercent = baseMaturity > 0 ? (r.wealthLost / baseMaturity) * 100 : 0;
              return (
                <tr key={r.delayYears} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2.5 pr-4 ad-mono">
                    {r.delayYears === 0 ? 'Start Today' : `${r.delayYears} year(s)`}
                  </td>
                  <td className="py-2.5 pr-4 text-right ad-num">{formatInr(r.invested)}</td>
                  <td className="py-2.5 pr-4 text-right ad-num font-medium">
                    {formatInr(r.maturityValue)}
                  </td>
                  <td className="py-2.5 pr-4 text-right ad-num text-[var(--ad-critical)]">
                    {r.wealthLost > 0 ? `-${formatInr(r.wealthLost)}` : '—'}
                  </td>
                  <td className="py-2.5 text-right ad-num text-[var(--ad-muted)]">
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
