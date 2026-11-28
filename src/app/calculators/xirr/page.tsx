'use client';

import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ClipboardImport,
  Plus,
  SortAsc,
  Trash,
} from 'reicon-react';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { CalculatorToolbar } from '@/components/CalculatorToolbar';
import { MetricTooltip } from '@/components/MetricTooltip';
import { NumericInput } from '@/components/NumericInput';
import { ResultFlashWrap } from '@/components/ResultMetricTile';
import { Reicon } from '@/components/icons/Reicon';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { usePersistedForm } from '@/hooks/usePersistedForm';
import { calculateXirr } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import { parseXirrPaste, shiftIsoDate } from '@/lib/xirrPaste';
import type { XirrCashflow } from '@/types/finance';

interface XirrFormState {
  cashflows: XirrCashflow[];
}

const DEFAULT_XIRR: XirrFormState = {
  cashflows: [
    { date: '2021-01-01', amount: -100000 },
    { date: '2022-01-01', amount: -100000 },
    { date: '2023-01-01', amount: -100000 },
    { date: '2024-01-01', amount: -100000 },
    { date: '2025-01-01', amount: 525000 },
  ],
};

function isValidCashflowArray(raw: unknown): XirrFormState | null {
  if (!raw || typeof raw !== 'object') return null;
  const cf = (raw as { cashflows?: unknown }).cashflows;
  if (!Array.isArray(cf) || cf.length < 2) return null;
  const cleaned = cf.filter(
    (r): r is XirrCashflow =>
      Boolean(
        r &&
          typeof r.date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(r.date) &&
          typeof r.amount === 'number' &&
          Number.isFinite(r.amount),
      ),
  );
  return cleaned.length >= 2 ? { cashflows: cleaned } : null;
}

export default function XirrPage() {
  const { state, setState, reset, buildShareUrl } = usePersistedForm<XirrFormState>(
    'ad_calc_xirr',
    DEFAULT_XIRR,
    {
      serializeToQuery: (s) => {
        const sp = new URLSearchParams();
        sp.set('cf', s.cashflows.map((c) => `${c.date}:${c.amount}`).join(';'));
        return sp;
      },
      deserializeFromQuery: (sp) => {
        const raw = sp.get('cf');
        if (!raw) return null;
        const rows: XirrCashflow[] = [];
        for (const chunk of raw.split(';')) {
          const [date, amtStr] = chunk.split(':');
          const amt = Number(amtStr);
          if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(amt)) {
            rows.push({ date, amount: amt });
          }
        }
        return rows.length >= 2 ? { cashflows: rows } : null;
      },
      validateStored: isValidCashflowArray,
    },
  );

  const cashflows = state.cashflows;
  const setCashflows = (updater: (prev: XirrCashflow[]) => XirrCashflow[]) => {
    setState((prev) => ({ cashflows: updater(prev.cashflows) }));
  };

  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteMsg, setPasteMsg] = useState('');
  const [shiftDays, setShiftDays] = useState(30);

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

  function moveRow(i: number, delta: -1 | 1) {
    setCashflows((c) => {
      const target = i + delta;
      if (target < 0 || target >= c.length) return c;
      const copy = [...c];
      const [item] = copy.splice(i, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function sortByDate() {
    setCashflows((c) => [...c].sort((a, b) => a.date.localeCompare(b.date)));
  }

  function applyBulkDateShift(direction: 1 | -1) {
    const delta = Math.abs(Math.round(shiftDays || 0)) * direction;
    if (delta === 0) return;
    setCashflows((c) => c.map((r) => ({ ...r, date: shiftIsoDate(r.date, delta) })));
  }

  function handleApplyPaste(mode: 'replace' | 'append') {
    const parsed = parseXirrPaste(pasteText);
    if (parsed.rows.length === 0) {
      setPasteMsg(parsed.errors[0] ?? 'No valid DATE + AMOUNT rows detected.');
      return;
    }
    if (mode === 'replace') {
      setCashflows(() => parsed.rows);
    } else {
      setCashflows((prev) => [...prev, ...parsed.rows]);
    }
    setPasteMsg(
      `Imported ${parsed.rows.length} row(s)${
        parsed.errors.length > 0 ? ` (${parsed.errors.length} skipped)` : '.'
      }`,
    );
  }

  const shareSummary = `ArthaDvisor XIRR (${cashflows.length} flows): Invested ${formatInr(xirr.totalInvested)}, Inflows ${formatInr(xirr.totalInflows)}, XIRR ${xirr.converged && xirr.xirrPct !== null ? formatPct(xirr.xirrPct) : 'N/A'}`;

  return (
    <div className="p-5 sm:p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(01.8) // PLANNING CALCULATORS</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Cashflow XIRR / CAGR Calculator</h1>
        </div>
        <CalculatorToolbar onReset={reset} buildShareUrl={buildShareUrl} shareSummary={shareSummary}>
          <CsvExportButton
            filename="arthadvisor-xirr-cashflows.csv"
            rows={cashflows.map((c) => ({ date: c.date, amount: c.amount }))}
          />
          <PrintDossierButton />
        </CalculatorToolbar>
      </div>

      <p className="text-sm text-[var(--ad-graphite)] mb-5">
        Negative values represent investments/outflows; positive values represent redemptions or
        current valuation.
      </p>

      <div className="artha-sheet mb-6">
        <div className="flex flex-wrap justify-between items-center gap-2 mb-4">
          <h2 className="artha-eyebrow">IRREGULAR CASHFLOW SCHEDULE ({cashflows.length})</h2>
          <div className="flex flex-wrap items-center gap-2 artha-no-print">
            <button
              type="button"
              aria-expanded={showPaste}
              onClick={() => setShowPaste((s) => !s)}
              className="artha-btn-outline text-xs"
            >
              <Reicon icon={ClipboardImport} size={14} />
              Paste from Excel
            </button>
            <button type="button" onClick={sortByDate} className="artha-btn-outline text-xs">
              <Reicon icon={SortAsc} size={14} />
              Sort Date
            </button>
            <button type="button" onClick={addRow} className="artha-btn-outline text-xs">
              <Reicon icon={Plus} size={14} />
              Add Row
            </button>
          </div>
        </div>

        {showPaste && (
          <div className="artha-tile mb-4 flex flex-col gap-3 artha-no-print">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="artha-eyebrow text-[10px]">
                PASTE TAB-SEPARATED EXCEL ROWS (DATE &lt;TAB&gt; AMOUNT) OR CSV
              </p>
              <span className="artha-mono text-[10px] text-[var(--ad-muted)]">
                Supports YYYY-MM-DD, DD-MM-YYYY, DD-MMM-YYYY
              </span>
            </div>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'2022-01-15\t-50000\n2023-01-15\t-50000\n2025-01-15\t132000'}
              aria-label="Paste Excel or CSV cashflow rows"
              className="artha-input font-mono text-xs min-h-[96px]"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => handleApplyPaste('replace')} className="artha-btn text-xs">
                Replace Table
              </button>
              <button type="button" onClick={() => handleApplyPaste('append')} className="artha-btn-outline text-xs">
                Append Rows
              </button>
              {pasteMsg && (
                <span className="artha-mono text-xs text-[var(--ad-blue)] ml-auto">{pasteMsg}</span>
              )}
            </div>
          </div>
        )}

        {/* Bulk Date Shift Bar */}
        <div className="flex flex-wrap items-center gap-2 mb-4 pb-3 border-b border-[var(--ad-rule)] artha-no-print">
          <span className="artha-mono text-[11px] text-[var(--ad-muted)]">Bulk Shift Dates (days):</span>
          <NumericInput
            min={1}
            max={3650}
            value={shiftDays}
            onValueChange={setShiftDays}
            aria-label="Bulk shift days"
            className="artha-input w-24 text-xs"
          />
          <button
            type="button"
            onClick={() => applyBulkDateShift(-1)}
            className="artha-btn-outline text-xs px-3"
          >
            −{Math.abs(Math.round(shiftDays || 0))}d
          </button>
          <button
            type="button"
            onClick={() => applyBulkDateShift(1)}
            className="artha-btn-outline text-xs px-3"
          >
            +{Math.abs(Math.round(shiftDays || 0))}d
          </button>
        </div>

        <div className="artha-table-scroll overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--ad-rule)]">
                <th className="text-left py-2 pr-3 artha-eyebrow">Date</th>
                <th className="text-left py-2 pr-3 artha-eyebrow">Amount (₹)</th>
                <th className="text-left py-2 pr-3 artha-eyebrow">Flow Type</th>
                <th className="text-right py-2 artha-eyebrow artha-no-print">Reorder / Del</th>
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
                      className={`artha-input text-xs w-40 ${
                        cf.amount < 0 ? 'text-[var(--ad-critical)]' : 'text-[var(--ad-positive)]'
                      }`}
                    />
                  </td>
                  <td className="py-2 pr-3 artha-mono text-xs text-[var(--ad-muted)]">
                    {cf.amount < 0 ? 'Outflow (Invest)' : cf.amount > 0 ? 'Inflow (Val/Redeem)' : 'Zero'}
                  </td>
                  <td className="py-2 text-right artha-no-print">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={i === 0}
                        onClick={() => moveRow(i, -1)}
                        className="artha-circ text-[var(--ad-muted)] hover:text-[var(--ad-ink)] disabled:opacity-30"
                        aria-label={`Move row ${i + 1} up`}
                      >
                        <Reicon icon={ArrowUp} size={14} />
                      </button>
                      <button
                        type="button"
                        disabled={i === cashflows.length - 1}
                        onClick={() => moveRow(i, 1)}
                        className="artha-circ text-[var(--ad-muted)] hover:text-[var(--ad-ink)] disabled:opacity-30"
                        aria-label={`Move row ${i + 1} down`}
                      >
                        <Reicon icon={ArrowDown} size={14} />
                      </button>
                      {cashflows.length > 2 && (
                        <button
                          type="button"
                          onClick={() => removeRow(i)}
                          className="artha-circ text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
                          aria-label={`Remove cashflow row ${i + 1}`}
                        >
                          <Reicon icon={Trash} size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ResultFlashWrap
        watchValue={xirr.converged && xirr.xirrPct !== null ? xirr.xirrPct.toFixed(4) : 'none'}
        className="artha-sheet grid grid-cols-2 sm:grid-cols-4 gap-4"
      >
        <div>
          <p className="artha-eyebrow text-[10px] mb-1">Total Invested</p>
          <p className="artha-num text-xl font-semibold">{formatInr(xirr.totalInvested)}</p>
        </div>
        <div>
          <p className="artha-eyebrow text-[10px] mb-1">Total Inflows</p>
          <p className="artha-num text-xl font-semibold text-[var(--ad-positive)]">
            {formatInr(xirr.totalInflows)}
          </p>
        </div>
        <div>
          <p className="artha-eyebrow text-[10px] mb-1">Net Profit</p>
          <p className="artha-num text-xl font-semibold">
            {formatInr(xirr.netProfit)}{' '}
            <span className="artha-mono text-xs text-[var(--ad-muted)]">
              ({formatPct(xirr.absoluteReturnPct, 1)})
            </span>
          </p>
        </div>
        <div>
          <p className="artha-eyebrow text-[10px] mb-1 flex items-center gap-1">
            <span>Annualized XIRR</span>
            <MetricTooltip
              term="XIRR"
              description="Extended Internal Rate of Return — annualized compounded return accounting for the exact calendar dates of irregular inflows and outflows."
            />
          </p>
          {xirr.converged && xirr.xirrPct !== null ? (
            <p
              className={`artha-num text-2xl font-semibold ${
                xirr.xirrPct >= 0 ? 'text-[var(--ad-blue)]' : 'text-[var(--ad-critical)]'
              }`}
            >
              {formatPct(xirr.xirrPct)}
            </p>
          ) : (
            <p className="artha-mono text-xs text-[var(--ad-muted)]">Needs ≥1 outflow &amp; inflow</p>
          )}
        </div>
      </ResultFlashWrap>
    </div>
  );
}
