'use client';

import { useMemo, useState } from 'react';
import { Plus, Trash } from 'reicon-react';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { NumericInput } from '@/components/NumericInput';
import { Reicon } from '@/components/icons/Reicon';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { calculateXirr } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import type { XirrCashflow } from '@/types/finance';

export default function XirrPage() {
  const [cashflows, setCashflows] = useState<XirrCashflow[]>([
    { date: '2021-01-01', amount: -100000 },
    { date: '2022-01-01', amount: -100000 },
    { date: '2023-01-01', amount: -100000 },
    { date: '2024-01-01', amount: -100000 },
    { date: '2025-01-01', amount: 525000 },
  ]);

  const xirr = useMemo(() => calculateXirr(cashflows), [cashflows]);

  function addRow() {
    setCashflows((c) => [...c, { date: new Date().toISOString().slice(0, 10), amount: 0 }]);
  }

  function updateRow(i: number, key: keyof XirrCashflow, val: string | number) {
    setCashflows((c) => c.map((r, idx) => (idx === i ? { ...r, [key]: val } : r)));
  }

  function removeRow(i: number) {
    setCashflows((c) => c.filter((_, idx) => idx !== i));
  }

  return (
    <div className="p-5 sm:p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.8) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">Cashflow XIRR / CAGR Calculator</h1>
        </div>
        <div className="flex items-center gap-2 ad-no-print">
          <CsvExportButton
            filename="arthadvisor-xirr-cashflows.csv"
            rows={cashflows.map((c) => ({ date: c.date, amount: c.amount }))}
          />
          <PrintDossierButton />
        </div>
      </div>

      <p className="text-sm text-[var(--ad-graphite)] mb-5">
        Negative values represent investments/outflows; positive values represent redemptions or
        current valuation.
      </p>

      <div className="ad-sheet mb-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="ad-eyebrow">IRREGULAR CASHFLOW SCHEDULE</h2>
          <button type="button" onClick={addRow} className="ad-btn-outline text-xs ad-no-print">
            <Reicon icon={Plus} size={14} />
            Add Cashflow
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--ad-rule)]">
                <th className="text-left py-2 pr-3 ad-eyebrow">Date</th>
                <th className="text-left py-2 pr-3 ad-eyebrow">Amount (₹)</th>
                <th className="text-left py-2 pr-3 ad-eyebrow">Flow Type</th>
                <th className="w-12 ad-no-print"></th>
              </tr>
            </thead>
            <tbody>
              {cashflows.map((cf, i) => (
                <tr key={i} className="border-b border-[var(--ad-rule)]/50">
                  <td className="py-2 pr-3">
                    <BlueprintDatePicker
                      value={cf.date}
                      onChange={(iso) => updateRow(i, 'date', iso)}
                      ariaLabel={`Cashflow ${i + 1} date`}
                      className="w-40"
                    />
                  </td>
                  <td className="py-2 pr-3">
                    <NumericInput
                      step={500}
                      value={cf.amount}
                      onValueChange={(v) => updateRow(i, 'amount', v)}
                      aria-label={`Cashflow ${i + 1} amount`}
                      className={`ad-input text-xs w-40 ${
                        cf.amount < 0 ? 'text-[var(--ad-critical)]' : 'text-[var(--ad-positive)]'
                      }`}
                    />
                  </td>
                  <td className="py-2 pr-3 ad-mono text-xs text-[var(--ad-muted)]">
                    {cf.amount < 0 ? 'Outflow (Invest)' : cf.amount > 0 ? 'Inflow (Val/Redeem)' : 'Zero'}
                  </td>
                  <td className="py-2 text-right ad-no-print">
                    {cashflows.length > 2 && (
                      <button
                        type="button"
                        onClick={() => removeRow(i)}
                        className="ad-circ text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
                        aria-label={`Remove cashflow row ${i + 1}`}
                      >
                        <Reicon icon={Trash} size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ad-sheet grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Total Invested</p>
          <p className="ad-num text-xl font-semibold">{formatInr(xirr.totalInvested)}</p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Total Inflows</p>
          <p className="ad-num text-xl font-semibold text-[var(--ad-positive)]">
            {formatInr(xirr.totalInflows)}
          </p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Net Profit</p>
          <p className="ad-num text-xl font-semibold">
            {formatInr(xirr.netProfit)}{' '}
            <span className="ad-mono text-xs text-[var(--ad-muted)]">
              ({formatPct(xirr.absoluteReturnPct, 1)})
            </span>
          </p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Annualized XIRR</p>
          {xirr.converged && xirr.xirrPct !== null ? (
            <p
              className={`ad-num text-2xl font-semibold ${
                xirr.xirrPct >= 0 ? 'text-[var(--ad-blue)]' : 'text-[var(--ad-critical)]'
              }`}
            >
              {formatPct(xirr.xirrPct)}
            </p>
          ) : (
            <p className="ad-mono text-xs text-[var(--ad-muted)]">Needs ≥1 outflow &amp; inflow</p>
          )}
        </div>
      </div>
    </div>
  );
}
