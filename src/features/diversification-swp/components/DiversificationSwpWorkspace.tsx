'use client';

import { useMemo, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  InfoCircle,
  Plus,
  Trash,
  Upload,
} from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintDatePicker } from '@/components/BlueprintDatePicker';
import { MetricTooltip } from '@/components/MetricTooltip';
import { NumericInput } from '@/components/NumericInput';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { BlueprintCheckbox } from '@/components/BlueprintCheckbox';
import { Reicon } from '@/components/icons/Reicon';
import {
  CsvExportButton,
  PrintDossierButton,
  PrintDossierHeader,
} from '@/features/reports';
import { simulateDiversifiedSwpPortfolio } from '@/lib/finance/taxEngine';
import { formatDateIn, formatInr, formatInrCompact, formatPct } from '@/lib/formatters';
import { parseSwpScenarioJson, serializeSwpScenario } from '@/lib/swpScenario';
import type {
  AssetClass,
  BucketAllocation,
  DiversificationSimInput,
} from '@/types/finance';

type DetailTab = 'portfolio' | 'tax' | 'swp' | 'lots';

const ASSET_CLASS_LABELS: Record<AssetClass, string> = {
  equity: 'Equity (≥65% Eq · 12m LTCG)',
  hybrid_equity: 'Hybrid Equity (≥65% Eq · 12m)',
  hybrid_debt: 'Hybrid Debt (35–65% · 24m)',
  debt: 'Debt / Liquid (Slab Rate)',
  gold: 'Gold ETF / FoF (24m LTCG)',
};

const PRESETS: Record<string, DiversificationSimInput> = {
  retiree4Bucket: {
    startDate: '2025-04-01',
    swpStartDate: '2028-04-01',
    initialAmount: 10_000_000,
    simulationYears: 15,
    buckets: [
      {
        id: 'b-eq',
        label: 'Flexi + Nifty Equity',
        assetClass: 'equity',
        allocationPct: 45,
        expectedReturnPct: 12,
      },
      {
        id: 'b-hyb-eq',
        label: 'Equity Savings / Hybrid',
        assetClass: 'hybrid_equity',
        allocationPct: 15,
        expectedReturnPct: 9.5,
      },
      {
        id: 'b-debt',
        label: 'Corporate Bond & Liquid',
        assetClass: 'debt',
        allocationPct: 25,
        expectedReturnPct: 7.2,
        purchasedBeforeApr2023: false,
      },
      {
        id: 'b-gold',
        label: 'Gold ETF Bucket',
        assetClass: 'gold',
        allocationPct: 15,
        expectedReturnPct: 8.5,
      },
    ],
    enableSwp: true,
    initialMonthlySwp: 55_000,
    annualSwpIncreasePct: 6,
    swpSourceOrder: 'debt_first',
    annualRebalance: true,
    investorSlabRatePct: 30,
    includeCess: true,
    equityLtcgExemptionInr: 125_000,
    taxPaymentMode: 'from_portfolio',
  },
  classic6040: {
    startDate: '2025-04-01',
    swpStartDate: '2026-04-01',
    initialAmount: 5_000_000,
    simulationYears: 12,
    buckets: [
      {
        id: 'b-eq',
        label: 'Nifty 50 Index Equity',
        assetClass: 'equity',
        allocationPct: 60,
        expectedReturnPct: 12,
      },
      {
        id: 'b-debt',
        label: 'Short Duration Debt',
        assetClass: 'debt',
        allocationPct: 40,
        expectedReturnPct: 7,
        purchasedBeforeApr2023: false,
      },
    ],
    enableSwp: true,
    initialMonthlySwp: 25_000,
    annualSwpIncreasePct: 5,
    swpSourceOrder: 'debt_first',
    annualRebalance: false,
    investorSlabRatePct: 30,
    includeCess: true,
    equityLtcgExemptionInr: 125_000,
    taxPaymentMode: 'from_portfolio',
  },
};

export function DiversificationSwpWorkspace() {
  const [input, setInput] = useState<DiversificationSimInput>(PRESETS.retiree4Bucket);
  const [detailTab, setDetailTab] = useState<DetailTab>('portfolio');
  const [swpYear, setSwpYear] = useState(1);
  const [scenarioNotice, setScenarioNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null,
  );

  function handleExportScenario() {
    const json = serializeSwpScenario(input);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arthadvisor-swp-scenario-${input.startDate}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setScenarioNotice({ kind: 'ok', text: 'Exported SWP scenario JSON.' });
  }

  async function handleImportScenario(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = parseSwpScenarioJson(text);
      setInput(loaded);
      setSwpYear(1);
      setScenarioNotice({ kind: 'ok', text: `Loaded scenario from ${file.name}.` });
    } catch (err) {
      setScenarioNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed to import scenario JSON.',
      });
    }
  }

  const dateInvalid = input.swpStartDate < input.startDate;
  const totalAllocationPct = input.buckets.reduce((s, b) => s + b.allocationPct, 0);

  const result = useMemo(
    () => simulateDiversifiedSwpPortfolio(input),
    [input],
  );

  const clampedSwpYear = Math.min(swpYear, input.simulationYears);
  const currentYearSwpRows = result.swpDetailsByYear[clampedSwpYear] ?? [];

  const chartData = useMemo(
    () =>
      result.yearlyRows.map((row) => ({
        label: `Y${row.year}`,
        debt: Math.round(row.debtTotal),
        equity: Math.round(row.equityTotal),
        other: Math.round(row.otherTotal),
        gross: Math.round(row.grossPortfolioValue),
        postTax: Math.round(row.postTaxCumulativeValue),
      })),
    [result.yearlyRows],
  );

  function updateBucket(id: string, patch: Partial<BucketAllocation>) {
    setInput((prev) => ({
      ...prev,
      buckets: prev.buckets.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    }));
  }

  function addBucket() {
    const newId = `b-${Date.now()}`;
    setInput((prev) => ({
      ...prev,
      buckets: [
        ...prev.buckets,
        {
          id: newId,
          label: `Bucket ${prev.buckets.length + 1}`,
          assetClass: 'equity',
          allocationPct: 10,
          expectedReturnPct: 11,
        },
      ],
    }));
  }

  function removeBucket(id: string) {
    if (input.buckets.length <= 1) return;
    setInput((prev) => ({
      ...prev,
      buckets: prev.buckets.filter((b) => b.id !== id),
    }));
  }

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <PrintDossierHeader
        title="Diversification & Tax-Optimized SWP Dossier"
        subtitle={`Initial Corpus ${formatInr(input.initialAmount)} · ${input.simulationYears}Y Horizon · Slab ${input.investorSlabRatePct}%${input.includeCess ? ' + 4% Cess' : ''}`}
      />

      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(04) // MULTI-BUCKET FIFO TAX &amp; SWP SIMULATOR</p>
          <h1 className="artha-display text-3xl sm:text-4xl">
            <span className="text-[var(--ad-muted)]">Tax-Aware</span> Diversification &amp; SWP
          </h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1.5 max-w-2xl">
            FIFO unit-lot accounting, pre-SWP deferral tracking, annual rebalancing, and accurate
            Indian FY 2024–26 Equity (20% STCG / 12.5% LTCG + ₹1.25L exemption) vs Debt slab-rate
            taxation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 artha-no-print">
          <button
            type="button"
            onClick={() => {
              setInput(PRESETS.retiree4Bucket);
              setSwpYear(1);
            }}
            className="artha-chip text-xs"
          >
            Preset: 4-Bucket Retiree
          </button>
          <button
            type="button"
            onClick={() => {
              setInput(PRESETS.classic6040);
              setSwpYear(1);
            }}
            className="artha-chip text-xs"
          >
            Preset: Classic 60/40
          </button>
          <button type="button" onClick={handleExportScenario} className="artha-btn-outline text-xs">
            <Reicon icon={Download} size={14} />
            Export Scenario
          </button>
          <label className="artha-btn-outline text-xs cursor-pointer">
            <Reicon icon={Upload} size={14} />
            Import Scenario
            <input
              type="file"
              accept=".json,application/json"
              onChange={handleImportScenario}
              className="artha-sr"
            />
          </label>
          <PrintDossierButton />
        </div>
      </div>

      {scenarioNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`artha-no-print mb-5 text-xs px-3 py-2 rounded border ${
            scenarioNotice.kind === 'err'
              ? 'bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border-[var(--ad-critical)]/25'
              : 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)] border-[var(--ad-positive)]/25'
          }`}
        >
          {scenarioNotice.text}
        </div>
      )}

      {/* Main Grid: Configuration (Left) + Analytics (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 mb-8">
        {/* Left Config Panel */}
        <div className="xl:col-span-5 flex flex-col gap-5">
          {/* Core Parameters */}
          <div className="artha-sheet flex flex-col gap-4">
            <h2 className="artha-eyebrow">1. CORPUS &amp; DEFERRAL DATES</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">Investment Start</span>
                <BlueprintDatePicker
                  ariaLabel="Investment Start"
                  value={input.startDate}
                  onChange={(iso) => setInput((p) => ({ ...p, startDate: iso }))}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">SWP Initiation</span>
                <BlueprintDatePicker
                  ariaLabel="SWP Initiation"
                  value={input.swpStartDate}
                  onChange={(iso) => setInput((p) => ({ ...p, swpStartDate: iso }))}
                />
              </div>
            </div>
            {dateInvalid && (
              <p className="text-xs text-[var(--ad-critical)]">
                SWP initiation date should be on or after investment start date.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">Initial Corpus (₹)</span>
                <NumericInput
                  min={10000}
                  step={100000}
                  value={input.initialAmount}
                  onValueChange={(v) =>
                    setInput((p) => ({ ...p, initialAmount: Math.max(0, v) }))
                  }
                  className="artha-input"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">Horizon (Years)</span>
                <NumericInput
                  min={1}
                  max={40}
                  step={1}
                  value={input.simulationYears}
                  onValueChange={(v) =>
                    setInput((p) => ({
                      ...p,
                      simulationYears: Math.max(1, Math.min(40, v)),
                    }))
                  }
                  className="artha-input"
                />
              </label>
            </div>
          </div>

          {/* Multi-Bucket Allocation */}
          <div className="artha-sheet flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="artha-eyebrow">2. ASSET BUCKETS</h2>
                <p className="artha-mono text-[11px] text-[var(--ad-muted)]">
                  Allocation Sum: {totalAllocationPct.toFixed(0)}%{' '}
                  {Math.abs(totalAllocationPct - 100) > 0.1 && '(auto-normalized to 100%)'}
                </p>
              </div>
              <button type="button" onClick={addBucket} className="artha-btn-outline text-xs px-3 shrink-0 whitespace-nowrap artha-no-print">
                <Reicon icon={Plus} size={14} />
                Add Bucket
              </button>
            </div>

            <div className="space-y-3">
              {input.buckets.map((bucket) => (
                <div key={bucket.id} className="artha-tile p-3 space-y-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={bucket.label}
                      onChange={(e) => updateBucket(bucket.id, { label: e.target.value })}
                      aria-label="Bucket label"
                      className="artha-input text-xs py-1.5 flex-1 bg-[var(--ad-sheet)]"
                    />
                    {input.buckets.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeBucket(bucket.id)}
                        className="artha-circ text-[var(--ad-muted)] hover:text-[var(--ad-critical)] artha-no-print"
                        aria-label={`Remove ${bucket.label}`}
                      >
                        <Reicon icon={Trash} size={14} />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <div className="sm:col-span-12">
                      <BlueprintSelect
                        ariaLabel="Asset class"
                        value={bucket.assetClass}
                        onChange={(v) => updateBucket(bucket.id, { assetClass: v as AssetClass })}
                        options={(Object.keys(ASSET_CLASS_LABELS) as AssetClass[]).map((ac) => ({
                          value: ac,
                          label: ASSET_CLASS_LABELS[ac],
                        }))}
                      />
                    </div>
                    <label className="sm:col-span-3 flex flex-col gap-0.5">
                      <span className="artha-mono text-[10px] text-[var(--ad-muted)]">Weight %</span>
                      <NumericInput
                        min={0}
                        max={100}
                        value={bucket.allocationPct}
                        onValueChange={(v) =>
                          updateBucket(bucket.id, {
                            allocationPct: Math.max(0, v),
                          })
                        }
                        className="artha-input text-xs bg-[var(--ad-sheet)]"
                      />
                    </label>
                    <label className="sm:col-span-3 flex flex-col gap-0.5">
                      <span className="artha-mono text-[10px] text-[var(--ad-muted)]">Return %</span>
                      <NumericInput
                        min={-10}
                        max={30}
                        step={0.5}
                        value={bucket.expectedReturnPct}
                        onValueChange={(v) =>
                          updateBucket(bucket.id, {
                            expectedReturnPct: v,
                          })
                        }
                        className="artha-input text-xs bg-[var(--ad-sheet)]"
                      />
                    </label>
                  </div>

                  {(bucket.assetClass === 'debt' || bucket.assetClass === 'hybrid_debt') && (
                    <BlueprintCheckbox
                      checked={bucket.purchasedBeforeApr2023 ?? false}
                      onChange={(checked) =>
                        updateBucket(bucket.id, { purchasedBeforeApr2023: checked })
                      }
                      label="Grandfathered pre-Apr 1, 2023 units (12.5% LTCG after 24m)"
                    />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* SWP & Tax Rules */}
          <div className="artha-sheet flex flex-col gap-4">
            <h2 className="artha-eyebrow">3. SWP, REBALANCING &amp; TAX PROFILE</h2>

            <BlueprintCheckbox
              checked={input.enableSwp}
              onChange={(checked) => setInput((p) => ({ ...p, enableSwp: checked }))}
              label={<span className="font-medium">Enable Systematic Withdrawal Plan (SWP)</span>}
            />

            {input.enableSwp && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--ad-graphite)]">
                    Monthly SWP (₹)
                  </span>
                  <NumericInput
                    min={0}
                    step={1000}
                    value={input.initialMonthlySwp}
                    onValueChange={(v) =>
                      setInput((p) => ({
                        ...p,
                        initialMonthlySwp: Math.max(0, v),
                      }))
                    }
                    className="artha-input"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--ad-graphite)]">
                    Annual Step-Up (%)
                  </span>
                  <NumericInput
                    min={0}
                    max={25}
                    step={0.5}
                    value={input.annualSwpIncreasePct}
                    onValueChange={(v) =>
                      setInput((p) => ({
                        ...p,
                        annualSwpIncreasePct: Math.max(0, v),
                      }))
                    }
                    className="artha-input"
                  />
                </label>
                <div className="sm:col-span-2 flex flex-col gap-1">
                  <span className="text-xs font-medium text-[var(--ad-graphite)]">
                    Withdrawal Source Order
                  </span>
                  <BlueprintSelect
                    ariaLabel="Withdrawal Source Order"
                    value={input.swpSourceOrder}
                    onChange={(v) =>
                      setInput((p) => ({
                        ...p,
                        swpSourceOrder: v as DiversificationSimInput['swpSourceOrder'],
                      }))
                    }
                    options={[
                      { value: 'debt_first', label: 'Debt / Cash Buffer First (Sequence-Risk Shield)' },
                      {
                        value: 'rebalance_equity_to_debt',
                        label: 'Trim Overweight Equity First (Dynamic Glidepath)',
                      },
                      { value: 'proportional', label: 'Proportional Across All Buckets' },
                    ]}
                  />
                </div>
              </div>
            )}

            <BlueprintCheckbox
              checked={input.annualRebalance}
              onChange={(checked) => setInput((p) => ({ ...p, annualRebalance: checked }))}
              label="Annual Rebalancing to Target Allocation"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--ad-rule)]">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">
                  Income Tax Slab (%)
                </span>
                <BlueprintSelect
                  ariaLabel="Income Tax Slab"
                  value={String(input.investorSlabRatePct)}
                  onChange={(v) =>
                    setInput((p) => ({ ...p, investorSlabRatePct: Number(v) }))
                  }
                  options={[0, 5, 10, 15, 20, 25, 30].map((s) => ({
                    value: String(s),
                    label: `${s}% Slab`,
                  }))}
                />
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--ad-graphite)]">
                  Sec 112A Equity LTCG Exempt (₹)
                </span>
                <NumericInput
                  min={0}
                  step={5000}
                  value={input.equityLtcgExemptionInr}
                  onValueChange={(v) =>
                    setInput((p) => ({
                      ...p,
                      equityLtcgExemptionInr: Math.max(0, v),
                    }))
                  }
                  className="artha-input"
                />
              </label>
            </div>

            <BlueprintCheckbox
              checked={input.includeCess}
              onChange={(checked) => setInput((p) => ({ ...p, includeCess: checked }))}
              label="Include 4% Health & Education Cess on capital gains tax"
            />

            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-[var(--ad-graphite)]">
                Annual Tax Settlement Mode
              </span>
              <BlueprintSelect
                ariaLabel="Annual Tax Settlement Mode"
                value={input.taxPaymentMode ?? 'from_portfolio'}
                onChange={(v) =>
                  setInput((p) => ({
                    ...p,
                    taxPaymentMode: v as 'from_portfolio' | 'external_cash',
                  }))
                }
                options={[
                  {
                    value: 'from_portfolio',
                    label: 'Funded From Portfolio Annually (Models Tax Compounding Drag)',
                  },
                  {
                    value: 'external_cash',
                    label: 'Paid Out-of-Pocket Separately (Gross Corpus Untouched)',
                  },
                ]}
              />
            </div>
          </div>
        </div>

        {/* Right Output Panel */}
        <div className="xl:col-span-7 flex flex-col gap-6">
          {/* 4 Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="artha-sheet">
              <p className="artha-eyebrow text-[10px]">FINAL PORTFOLIO</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-blue)] mt-1">
                {formatInrCompact(result.finalPortfolioValue)}
              </p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-0.5">
                {formatInr(result.finalPortfolioValue)}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow text-[10px]">TOTAL SWP DRAWN</p>
              <p className="artha-num text-xl font-semibold mt-1">
                {formatInrCompact(result.totalSwpWithdrawn)}
              </p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-0.5">
                {result.swpDepleted ? 'Depleted early' : 'Sustained'}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow text-[10px]">TOTAL TAXES PAID</p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-warning)] mt-1">
                {formatInrCompact(result.totalTaxesPaid)}
              </p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-0.5">
                Gains: {formatInrCompact(result.totalCapitalGains)}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow text-[10px] tracking-[0.08em] leading-tight flex items-center gap-1 flex-wrap">
                <span>NET AFTER-TAX WEALTH</span>
                <MetricTooltip
                  term="Net After-Tax Wealth"
                  description="Closing portfolio value adjusted for capital gains tax liability (Equity Sec 112A 12.5% LTCG / 20% STCG + Debt slab tax + 4% Cess)."
                />
              </p>
              <p className="artha-num text-xl font-semibold text-[var(--ad-positive)] mt-1">
                {formatInrCompact(result.netAfterTaxWealth)}
              </p>
              <p className="artha-mono text-[10px] text-[var(--ad-muted)] mt-0.5">
                {(input.taxPaymentMode ?? 'external_cash') === 'from_portfolio'
                  ? 'Post Annual Tax Settlement'
                  : 'Ending − External Taxes'}
              </p>
            </div>
          </div>

          {/* Trajectory Chart */}
          <BlueprintChartFrame
            title="Multi-Bucket Growth & Net Wealth Trajectory"
            chartType="line"
            csvFilename="arthadvisor-swp-simulation.csv"
            data={chartData}
            series={[
              { key: 'gross', name: 'Gross Portfolio', color: 'var(--ad-blue)' },
              { key: 'equity', name: 'Equity Buckets', color: 'var(--ad-ink)' },
              { key: 'debt', name: 'Debt Buckets', color: 'var(--ad-positive)' },
              { key: 'postTax', name: 'Post-Tax Wealth', color: 'var(--ad-warning)' },
            ]}
          />

          {/* 3-Tab Breakdown Tables */}
          <div className="artha-sheet">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ad-rule)] pb-3 mb-4 artha-no-print">
              <div className="flex flex-wrap gap-2" role="tablist">
                {(
                  [
                    { id: 'portfolio', label: 'Portfolio Summary' },
                    { id: 'tax', label: 'Annual Tax Summary (FY)' },
                    { id: 'swp', label: 'Monthly SWP Details' },
                    { id: 'lots', label: `FIFO Lot Ledger (${result.endingLots?.length ?? 0})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={detailTab === t.id}
                    onClick={() => setDetailTab(t.id)}
                    className={`artha-chip text-xs ${detailTab === t.id ? 'active' : ''}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {detailTab === 'portfolio' && (
                <CsvExportButton
                  filename="arthadvisor-yearly-portfolio.csv"
                  rows={result.yearlyRows.map((r) => ({
                    year: r.year,
                    calendarEndDate: r.calendarEndDate,
                    debtTotal: Math.round(r.debtTotal),
                    equityTotal: Math.round(r.equityTotal),
                    otherTotal: Math.round(r.otherTotal),
                    annualSwp: Math.round(r.annualSwp),
                    annualTax: Math.round(r.annualTax),
                    grossPortfolioValue: Math.round(r.grossPortfolioValue),
                    postTaxCumulativeValue: Math.round(r.postTaxCumulativeValue),
                  }))}
                />
              )}
              {detailTab === 'tax' && (
                <CsvExportButton
                  filename="arthadvisor-fy-tax-summary.csv"
                  rows={result.fyTaxRows.map((r) => ({ ...r }))}
                />
              )}
              {detailTab === 'swp' && (
                <CsvExportButton
                  filename={`arthadvisor-swp-year-${clampedSwpYear}.csv`}
                  rows={currentYearSwpRows.map((r) => ({ ...r }))}
                />
              )}
              {detailTab === 'lots' && (
                <CsvExportButton
                  filename="arthadvisor-fifo-lot-ledger.csv"
                  rows={(result.endingLots ?? []).map((lot) => ({
                    bucketLabel: lot.bucketLabel,
                    assetClass: lot.assetClass,
                    purchaseDate: lot.purchaseDate,
                    units: Number(lot.units.toFixed(4)),
                    costPerUnit: Number(lot.costPerUnit.toFixed(2)),
                    currentNav: Number(lot.currentNav.toFixed(2)),
                    currentValue: Math.round(lot.currentValue),
                    unrealizedGain: Math.round(lot.unrealizedGain),
                    holdingMonths: lot.holdingMonths,
                    taxStatus: lot.taxStatus,
                  }))}
                />
              )}
            </div>

            {detailTab === 'portfolio' && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      <th className="text-left py-2 pr-3 artha-eyebrow">Year</th>
                      <th className="text-right py-2 pr-3 artha-eyebrow">Debt</th>
                      <th className="text-right py-2 pr-3 artha-eyebrow">Equity</th>
                      <th className="text-right py-2 pr-3 artha-eyebrow">Other</th>
                      <th className="text-right py-2 pr-3 artha-eyebrow">Annual SWP</th>
                      <th className="text-right py-2 pr-3 artha-eyebrow">Tax</th>
                      <th className="text-right py-2 artha-eyebrow">Gross Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.yearlyRows.map((row) => (
                      <tr key={row.year} className="border-b border-[var(--ad-rule)]/50">
                        <td className="py-2 pr-3 artha-mono">
                          Y{row.year} <span className="text-[var(--ad-muted)]">({row.calendarEndDate})</span>
                        </td>
                        <td className="py-2 pr-3 text-right artha-num">{formatInr(row.debtTotal)}</td>
                        <td className="py-2 pr-3 text-right artha-num">{formatInr(row.equityTotal)}</td>
                        <td className="py-2 pr-3 text-right artha-num">{formatInr(row.otherTotal)}</td>
                        <td className="py-2 pr-3 text-right artha-num">{formatInr(row.annualSwp)}</td>
                        <td className="py-2 pr-3 text-right artha-num text-[var(--ad-warning)]">
                          {formatInr(row.annualTax)}
                        </td>
                        <td className="py-2 text-right artha-num font-semibold text-[var(--ad-blue)]">
                          {formatInr(row.grossPortfolioValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {detailTab === 'tax' && (
              <div className="overflow-x-auto">
                {result.fyTaxRows.length === 0 ? (
                  <p className="text-sm text-[var(--ad-muted)] py-6 text-center">
                    No redemptions or taxable rebalancing events occurred in this simulation.
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ad-rule)]">
                        <th className="text-left py-2 pr-3 artha-eyebrow">Financial Year</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Withdrawals</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Gains</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">112A Exempt</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">LTCG Tax</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">STCG Tax</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Slab Tax</th>
                        <th className="text-right py-2 artha-eyebrow">Total Tax</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.fyTaxRows.map((row) => (
                        <tr key={row.financialYear} className="border-b border-[var(--ad-rule)]/50">
                          <td className="py-2 pr-3 artha-mono font-medium">{row.financialYear}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(row.totalWithdrawals)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(row.totalCapitalGains)}</td>
                          <td className="py-2 pr-3 text-right artha-num text-[var(--ad-positive)]">
                            {formatInr(row.ltcgExemptionUsed)}
                          </td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(row.ltcgTax)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(row.stcgTax)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(row.slabTax)}</td>
                          <td className="py-2 text-right artha-num font-semibold text-[var(--ad-warning)]">
                            {formatInr(row.totalTax)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {detailTab === 'swp' && (
              <div>
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                  <span className="artha-mono text-xs font-medium">
                    SWP SCHEDULE: YEAR {clampedSwpYear} / {input.simulationYears}
                  </span>
                  <div className="flex items-center gap-2 artha-no-print">
                    <button
                      type="button"
                      disabled={clampedSwpYear <= 1}
                      onClick={() => setSwpYear((y) => Math.max(1, y - 1))}
                      className="artha-btn-outline text-xs px-3"
                    >
                      <Reicon icon={ChevronLeft} size={14} />
                      Prev Year
                    </button>
                    <button
                      type="button"
                      disabled={clampedSwpYear >= input.simulationYears}
                      onClick={() => setSwpYear((y) => Math.min(input.simulationYears, y + 1))}
                      className="artha-btn-outline text-xs px-3"
                    >
                      Next Year
                      <Reicon icon={ChevronRight} size={14} />
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  {currentYearSwpRows.length === 0 ? (
                    <p className="text-sm text-[var(--ad-muted)] py-6 text-center">
                      No SWP or rebalance redemptions in Year {clampedSwpYear} (within pre-SWP deferral window).
                    </p>
                  ) : (
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--ad-rule)]">
                          <th className="text-left py-2 pr-3 artha-eyebrow">Date</th>
                          <th className="text-left py-2 pr-3 artha-eyebrow">Bucket</th>
                          <th className="text-right py-2 pr-3 artha-eyebrow">Amount</th>
                          <th className="text-right py-2 pr-3 artha-eyebrow">Holding</th>
                          <th className="text-left py-2 pr-3 artha-eyebrow">Rule</th>
                          <th className="text-right py-2 pr-3 artha-eyebrow">Gains</th>
                          <th className="text-right py-2 artha-eyebrow">Tax</th>
                        </tr>
                      </thead>
                      <tbody>
                        {currentYearSwpRows.map((row, idx) => (
                          <tr key={`${row.date}-${row.bucketLabel}-${idx}`} className="border-b border-[var(--ad-rule)]/50">
                            <td className="py-2 pr-3 artha-mono">{formatDateIn(row.date)}</td>
                            <td className="py-2 pr-3">{row.bucketLabel}</td>
                            <td className="py-2 pr-3 text-right artha-num">{formatInr(row.amount)}</td>
                            <td className="py-2 pr-3 text-right artha-mono">{row.holdingMonths}m</td>
                            <td className="py-2 pr-3">
                              <span className="artha-pill text-[10px]">{row.taxCategory}</span>
                            </td>
                            <td className="py-2 pr-3 text-right artha-num">{formatInr(row.capitalGains)}</td>
                            <td className="py-2 text-right artha-num">
                              {formatInr(row.taxAmount)} ({formatPct(row.taxRatePct, 1)})
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            )}

            {detailTab === 'lots' && (
              <div className="overflow-x-auto">
                {(result.endingLots ?? []).length === 0 ? (
                  <p className="text-sm text-[var(--ad-muted)] py-6 text-center">
                    No surviving unit lots remain at the end of the simulation horizon.
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ad-rule)]">
                        <th className="text-left py-2 pr-3 artha-eyebrow">Bucket</th>
                        <th className="text-left py-2 pr-3 artha-eyebrow">Purchase Date</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Units</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Cost NAV</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">End Value</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Unrealized Gain</th>
                        <th className="text-right py-2 pr-3 artha-eyebrow">Age</th>
                        <th className="text-left py-2 artha-eyebrow">Tax Rule</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(result.endingLots ?? []).map((lot, idx) => (
                        <tr key={`${lot.bucketId}-${lot.purchaseDate}-${idx}`} className="border-b border-[var(--ad-rule)]/50">
                          <td className="py-2 pr-3 font-medium">{lot.bucketLabel}</td>
                          <td className="py-2 pr-3 artha-mono">{formatDateIn(lot.purchaseDate)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{lot.units.toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right artha-num">₹{lot.costPerUnit.toFixed(2)}</td>
                          <td className="py-2 pr-3 text-right artha-num">{formatInr(lot.currentValue)}</td>
                          <td className="py-2 pr-3 text-right artha-num text-[var(--ad-positive)]">
                            {formatInr(lot.unrealizedGain)}
                          </td>
                          <td className="py-2 pr-3 text-right artha-mono">{lot.holdingMonths}m</td>
                          <td className="py-2">
                            <span className="artha-pill text-[10px]">{lot.taxStatus}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>

          {/* Local Portfolio Auditor */}
          <div className="artha-sheet">
            <p className="artha-eyebrow mb-2">DETERMINISTIC PORTFOLIO &amp; TAX AUDITOR</p>
            <div className="space-y-2.5">
              {result.auditFindings.map((f) => {
                const badgeClass =
                  f.severity === 'critical'
                    ? 'bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border-[var(--ad-critical)]/25'
                    : f.severity === 'warning'
                      ? 'bg-[var(--ad-warning-soft)] text-[var(--ad-warning)] border-[var(--ad-warning)]/25'
                      : f.severity === 'opportunity'
                        ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] border-[var(--ad-blue-border)]'
                        : 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)] border-[var(--ad-positive)]/25';

                const Icon =
                  f.severity === 'critical' || f.severity === 'warning'
                    ? AlertTriangle
                    : f.severity === 'pass'
                      ? CheckCircle
                      : InfoCircle;

                return (
                  <div key={f.id} className="artha-tile p-3 flex items-start gap-3">
                    <div className={`p-1.5 rounded border shrink-0 ${badgeClass}`}>
                      <Reicon icon={Icon} size={16} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`artha-pill text-[10px] ${badgeClass}`}>{f.severity}</span>
                        <span className="font-medium text-xs">{f.title}</span>
                        {f.metricLabel && (
                          <span className="artha-mono text-[11px] text-[var(--ad-blue)] ml-auto">
                            {f.metricLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--ad-graphite)] mt-1">{f.detail}</p>
                      <p className="text-xs text-[var(--ad-ink)] mt-1">
                        <strong>Action:</strong> {f.recommendation}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tax Compliance Reference */}
          <div className="artha-tile text-xs text-[var(--ad-graphite)] space-y-1">
            <p className="artha-eyebrow text-[10px]">INDIAN CAPITAL GAINS COMPLIANCE NOTES</p>
            <p>
              • <strong>Equity (≥65%):</strong> 20% STCG (≤12m) · 12.5% LTCG (&gt;12m) with ₹1.25L/FY
              Section 112A exemption.
            </p>
            <p>
              • <strong>Debt (≤35%, bought ≥ Apr 1, 2023):</strong> Gains taxed at marginal income slab
              rate regardless of holding period.
            </p>
            <p>
              • <strong>No TDS / Advance Tax:</strong> Resident MF redemptions carry no TDS; pay quarterly
              advance tax if annual tax liability exceeds ₹10,000.
            </p>
          </div>
        </div>
      </div>

      {/* Full Architectural Print Dossier */}
      <div className="artha-print-only artha-print-break mt-8 pt-6 border-t border-[var(--ad-rule)]">
        <p className="artha-eyebrow text-[10px] mb-2">SIMULATION PARAMETERS</p>
        <div className="grid grid-cols-3 gap-3 text-xs mb-6">
          <div>Final Portfolio: <strong className="artha-num">{formatInrCompact(result.finalPortfolioValue)}</strong></div>
          <div>Horizon: <strong className="artha-num">{result.yearlyRows.length} yrs</strong></div>
          <div>Total SWP: <strong className="artha-num">{input.enableSwp ? formatInrCompact(result.totalSwpWithdrawn) : 'Disabled'}</strong></div>
          <div>Annual Rebalance: <strong>{input.annualRebalance ? 'Yes' : 'No'}</strong></div>
          <div>Total Tax Paid: <strong className="artha-num">{formatInrCompact(result.totalTaxesPaid)}</strong></div>
          <div>4% Cess: <strong>{input.includeCess ? 'Included' : 'Excluded'}</strong></div>
        </div>

        <p className="artha-eyebrow text-[10px] mb-2">COMPLETE YEAR-BY-YEAR SCHEDULE (YEAR 1–{result.yearlyRows.length})</p>
        <table className="w-full text-[11px] border-collapse">
          <thead>
            <tr className="border-b border-[var(--ad-rule)]">
              <th className="text-left py-1.5 pr-2">Year</th>
              <th className="text-right py-1.5 pr-2">Debt</th>
              <th className="text-right py-1.5 pr-2">Equity</th>
              <th className="text-right py-1.5 pr-2">SWP</th>
              <th className="text-right py-1.5 pr-2">Tax</th>
              <th className="text-right py-1.5">Post-Tax Value</th>
            </tr>
          </thead>
          <tbody>
            {result.yearlyRows.map((row) => (
              <tr key={row.year} className="border-b border-[var(--ad-rule)]/50">
                <td className="py-1 pr-2 artha-mono">Y{row.year} ({row.calendarEndDate})</td>
                <td className="py-1 pr-2 text-right artha-num">{formatInrCompact(row.debtTotal)}</td>
                <td className="py-1 pr-2 text-right artha-num">{formatInrCompact(row.equityTotal)}</td>
                <td className="py-1 pr-2 text-right artha-num">{formatInrCompact(row.annualSwp)}</td>
                <td className="py-1 pr-2 text-right artha-num">{formatInrCompact(row.annualTax)}</td>
                <td className="py-1 text-right artha-num font-medium">{formatInrCompact(row.postTaxCumulativeValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
