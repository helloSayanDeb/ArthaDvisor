'use client';

import { useMemo, useState } from 'react';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { NumericInput } from '@/components/NumericInput';
import { BlueprintCheckbox } from '@/components/BlueprintCheckbox';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { calculateElssTaxSavings } from '@/lib/finance/calculators';
import { formatInr, formatPct } from '@/lib/formatters';
import type { ElssInput } from '@/types/finance';

const SLAB_OPTIONS = [5, 10, 15, 20, 25, 30];

export default function ElssPage() {
  const [form, setForm] = useState<ElssInput>({
    annualInvestment: 150000,
    taxSlabPct: 30,
    expectedReturnPct: 13,
    years: 10,
    includeCess: true,
  });

  const result = useMemo(() => calculateElssTaxSavings(form), [form]);

  function set(key: keyof ElssInput, v: number | boolean) {
    setForm((f) => ({ ...f, [key]: v }));
  }

  const effectiveYears = Math.max(3, Math.min(35, Math.round(form.years || 3)));
  const totalInvested = form.annualInvestment * effectiveYears;
  const absReturnPct =
    totalInvested > 0 ? ((result.projectedCorpus - totalInvested) / totalInvested) * 100 : 0;

  return (
    <div className="p-5 sm:p-8 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(01.7) // PLANNING CALCULATORS</p>
          <h1 className="ad-display text-2xl sm:text-3xl">ELSS Section 80C Tax Saver</h1>
        </div>
        <div className="flex items-center gap-2 ad-no-print">
          <CsvExportButton
            filename="arthadvisor-elss-80c.csv"
            rows={[
              {
                annualInvestment: form.annualInvestment,
                eligible80C: result.eligible80C,
                taxSlabPct: form.taxSlabPct,
                annualTaxSaved: Math.round(result.annualTaxSaved),
                totalTaxSaved: Math.round(result.totalTaxSavedOverHorizon),
                projectedCorpus: Math.round(result.projectedCorpus),
                effectiveReturnBoostPct: Number(result.effectiveReturnBoostPct.toFixed(2)),
              },
            ]}
          />
          <PrintDossierButton />
        </div>
      </div>

      <div className="ad-sheet mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
          <label className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Annual ELSS Investment (₹)</span>
            <NumericInput
              min={500}
              step={5000}
              value={form.annualInvestment}
              onValueChange={(v) => set('annualInvestment', Math.max(0, v))}
              className="ad-input"
            />
            {form.annualInvestment > 150000 && (
              <p className="text-xs text-[var(--ad-warning)]">
                Section 80C deduction is capped at ₹1,50,000/FY; excess invests without 80C tax rebate.
              </p>
            )}
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="ad-eyebrow">Old Regime Tax Slab (%)</span>
            <BlueprintSelect
              ariaLabel="Old Regime Tax Slab"
              value={String(form.taxSlabPct)}
              onChange={(v) => set('taxSlabPct', Number(v))}
              options={SLAB_OPTIONS.map((s) => ({
                value: String(s),
                label: `${s}% Slab`,
              }))}
            />
          </div>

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
            <span className="ad-eyebrow">Horizon (Years, min 3Y lock-in)</span>
            <NumericInput
              min={3}
              max={35}
              step={1}
              value={form.years}
              onValueChange={(v) => set('years', v)}
              className="ad-input"
            />
          </label>
        </div>

        <BlueprintCheckbox
          checked={form.includeCess ?? true}
          onChange={(checked) => set('includeCess', checked)}
          label="Include 4% Health & Education Cess"
        />
      </div>

      <div className="ad-sheet grid grid-cols-2 sm:grid-cols-3 gap-5">
        <div className="col-span-2 sm:col-span-3 border-b border-[var(--ad-rule)] pb-4">
          <p className="ad-eyebrow text-[10px] mb-1">Annual Tax Saved (Eligible 80C: {formatInr(result.eligible80C)})</p>
          <p className="ad-num text-3xl font-semibold text-[var(--ad-blue)]">
            {formatInr(result.annualTaxSaved)}
          </p>
          <p className="text-xs text-[var(--ad-graphite)] mt-1">{result.lockInNote}</p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Total Invested</p>
          <p className="ad-num text-xl font-semibold">{formatInr(totalInvested)}</p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Projected Corpus</p>
          <p className="ad-num text-xl font-semibold text-[var(--ad-positive)]">
            {formatInr(result.projectedCorpus)}
          </p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Abs. Gain</p>
          <p className="ad-num text-lg font-semibold">{formatPct(absReturnPct)}</p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Cumulative Tax Saved</p>
          <p className="ad-num text-xl font-semibold text-[var(--ad-warning)]">
            {formatInr(result.totalTaxSavedOverHorizon)}
          </p>
        </div>
        <div>
          <p className="ad-eyebrow text-[10px] mb-1">Effective IRR Boost</p>
          <p className="ad-num text-xl font-semibold">+{formatPct(result.effectiveReturnBoostPct)}</p>
        </div>
      </div>
    </div>
  );
}
