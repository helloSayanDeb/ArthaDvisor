'use client';

import { Suspense, useEffect, useState, type ChangeEvent } from 'react';
import { Upload } from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { Reicon } from '@/components/icons/Reicon';
import { PrintDossierButton } from '@/features/reports';
import {
  parseDebtHoldingsWorkbook,
  type DebtDisclosureMetrics,
} from '@/lib/finance/advisorkhojAnalytics';
import { calculateRiskMetrics, calculateTrailingReturns } from '@/lib/finance/quant';
import { formatPct } from '@/lib/formatters';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';
import type { AmfiCategoriesResponse, AmfiCategoryScheme, MfNavSeriesResponse } from '@/types/mf';

interface DebtRankRow {
  schemeCode: number;
  schemeName: string;
  return1Y: number | null;
  return3Y: number | null;
  volatility: number;
  downside: number;
  sharpe: number;
  maxDd: number;
}

interface TerRow {
  Scheme_Name?: string;
  SchemeCat_Desc?: string;
  D_BER?: string;
  D_TotalTER?: string;
  R_BER?: string;
  R_TotalTER?: string;
  TER_Date?: string;
}

function DebtResearchInner() {
  const [debtCategories, setDebtCategories] = useState<string[]>([]);
  const [schemesByCategory, setSchemesByCategory] = useState<Record<string, AmfiCategoryScheme[]>>({});
  const [selectedCat, setSelectedCat] = useState('');
  const [rankRows, setRankRows] = useState<DebtRankRow[]>([]);
  const [loadingCat, setLoadingCat] = useState(true);
  const [ranking, setRanking] = useState(false);

  // Uploaded Debt Disclosure YTM / Maturity / Credit Quality
  const [debtMetrics, setDebtMetrics] = useState<DebtDisclosureMetrics | null>(null);
  const [uploadError, setUploadError] = useState('');

  // Live AMFI TER
  const [terMfId, setTerMfId] = useState('53');
  const [terRows, setTerRows] = useState<TerRow[]>([]);
  const [loadingTer, setLoadingTer] = useState(false);

  useEffect(() => {
    fetch('/api/mf/categories?segment=mf')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: AmfiCategoriesResponse | null) => {
        if (!d) return;
        const debts = d.categories.filter((c) => /debt|liquid|gilt|money market|floater/i.test(c));
        setDebtCategories(debts);
        setSchemesByCategory(d.schemesByCategory);
        if (debts.length > 0) {
          setSelectedCat(debts.find((c) => /corporate bond/i.test(c)) ?? debts[0]);
        }
        setLoadingCat(false);
      })
      .catch(() => setLoadingCat(false));
  }, []);

  async function rankDebtPeers() {
    if (!selectedCat) return;
    setRanking(true);
    setRankRows([]);
    try {
      const candidates = (schemesByCategory[selectedCat] ?? [])
        .filter((s) => s.planType === 'Direct' && s.optionType === 'Growth')
        .slice(0, 15);
      const out: DebtRankRow[] = [];
      for (let i = 0; i < candidates.length; i += 5) {
        const batch = candidates.slice(i, i + 5);
        const res = await Promise.all(
          batch.map(async (s) => {
            try {
              const r = await fetch(`/api/mf/${s.schemeCode}`);
              if (!r.ok) return null;
              const j: MfNavSeriesResponse = await r.json();
              const series = j.navSeries ?? [];
              if (series.length < 30) return null;
              const tr = calculateTrailingReturns(series);
              const risk = calculateRiskMetrics(series);
              return {
                schemeCode: s.schemeCode,
                schemeName: s.schemeName,
                return1Y: tr.return1Y,
                return3Y: tr.return3Y,
                volatility: risk.annualizedVolatilityPct,
                downside: risk.downsideDeviationPct,
                sharpe: risk.sharpeRatio,
                maxDd: risk.maxDrawdownPct,
              };
            } catch {
              return null;
            }
          }),
        );
        for (const row of res) {
          if (row) out.push(row);
        }
      }
      out.sort((a, b) => (b.return1Y ?? -99) - (a.return1Y ?? -99));
      setRankRows(out);
    } finally {
      setRanking(false);
    }
  }

  async function handleDebtExcel(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    try {
      const buf = await file.arrayBuffer();
      const parsed = parseDebtHoldingsWorkbook(buf);
      if (parsed.instrumentCount === 0) {
        setUploadError('Could not locate Instrument + % to NAV columns in uploaded Excel workbook.');
        return;
      }
      setDebtMetrics(parsed);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Failed to parse Debt disclosure');
    }
  }

  async function loadTer() {
    setLoadingTer(true);
    try {
      const res = await fetch(`/api/amfi/ter?mfId=${encodeURIComponent(terMfId)}`);
      const json = await res.json();
      setTerRows((json.rows ?? []).slice(0, 60));
    } catch {
      setTerRows([]);
    } finally {
      setLoadingTer(false);
    }
  }

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.5) // DEBT FUND RESEARCH</p>
          <h1 className="artha-display text-2xl sm:text-3xl">
            Debt Yield, Maturity, Credit Quality &amp; Risk
          </h1>
        </div>
        <PrintDossierButton />
      </div>

      {/* Section 1: Debt Disclosure Workbook Analyzer (Real SEBI AMC Data) */}
      <div className="artha-sheet flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="artha-eyebrow">SEBI MONTHLY DISCLOSURE ANALYZER</p>
            <h2 className="font-medium text-base">
              Debt Fund Maturity, YTM &amp; Credit Quality Breakdown
            </h2>
            <p className="text-xs text-[var(--ad-graphite)] mt-0.5">
              Upload any AMC monthly Debt portfolio Excel (.xlsx / .xls) downloaded from Factsheet/Statutory Disclosures to compute exact Weighted Avg YTM, Average Maturity &amp; Credit Rating tiers locally.
            </p>
          </div>
          <label className="artha-btn cursor-pointer text-xs">
            <Reicon icon={Upload} size={15} />
            <span>Upload Debt .xlsx</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleDebtExcel} className="hidden" />
          </label>
        </div>
        {uploadError && <p className="text-xs text-[var(--ad-critical)]">{uploadError}</p>}

        {debtMetrics && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2">
            <div className="grid grid-cols-2 gap-3 content-start">
              <div className="artha-tile">
                <p className="artha-eyebrow text-[10px]">WEIGHTED AVG YTM</p>
                <p className="artha-num text-2xl font-semibold text-[var(--ad-blue)]">
                  {debtMetrics.weightedAvgYtmPct !== null ? `${debtMetrics.weightedAvgYtmPct}%` : 'N/A in sheet'}
                </p>
              </div>
              <div className="artha-tile">
                <p className="artha-eyebrow text-[10px]">AVG MATURITY</p>
                <p className="artha-num text-2xl font-semibold">
                  {debtMetrics.weightedAvgMaturityYears !== null
                    ? `${debtMetrics.weightedAvgMaturityYears} Yrs`
                    : 'N/A in sheet'}
                </p>
              </div>
              <div className="artha-tile col-span-2">
                <p className="artha-eyebrow text-[10px] mb-2">INSTRUMENTS PARSED</p>
                <p className="artha-num text-lg font-semibold">{debtMetrics.instrumentCount} Debt Holdings</p>
              </div>
            </div>

            <BlueprintChartFrame
              title="Credit Quality Breakdown (% to NAV)"
              chartType="bar"
              yAxisFormat="pct"
              data={debtMetrics.creditQualityBreakdown.map((c) => ({
                label: c.ratingTier,
                weightPct: c.weightPct,
              }))}
              series={[{ key: 'weightPct', name: 'Weight %', color: 'var(--ad-blue)' }]}
            />
          </div>
        )}
      </div>

      {/* Section 2: Live Debt Category Returns & Volatility Ranking */}
      <div className="artha-sheet flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex-1 min-w-[240px]">
            <p className="artha-eyebrow mb-1.5">LIVE AMFI DEBT CATEGORY MONITOR</p>
            {loadingCat ? (
              <p className="text-xs text-[var(--ad-muted)]">Loading Debt categories…</p>
            ) : (
              <BlueprintSelect
                ariaLabel="Debt Category"
                value={selectedCat}
                onChange={setSelectedCat}
                options={debtCategories.map((c) => ({ value: c, label: c }))}
              />
            )}
          </div>
          <button
            type="button"
            onClick={rankDebtPeers}
            disabled={ranking || !selectedCat}
            className="artha-btn text-xs"
          >
            {ranking ? 'Analyzing Peers…' : 'Compare Debt Peer Returns & Volatility'}
          </button>
        </div>

        {rankRows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-3 artha-eyebrow">Debt Scheme</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">1Y Return</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">3Y CAGR</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Std Dev</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Downside Dev</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Sharpe</th>
                  <th className="text-right py-2 artha-eyebrow">MaxDD</th>
                </tr>
              </thead>
              <tbody>
                {rankRows.map((r) => (
                  <tr key={r.schemeCode} className="border-b border-[var(--ad-rule)]/50">
                    <td className="py-2 pr-3 font-medium">{r.schemeName}</td>
                    <td className="py-2 pr-3 text-right artha-num text-[var(--ad-blue)] font-semibold">
                      {formatPct(r.return1Y, 2)}
                    </td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.return3Y, 2)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.volatility, 2)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{formatPct(r.downside, 2)}</td>
                    <td className="py-2 pr-3 text-right artha-num">{r.sharpe.toFixed(2)}</td>
                    <td className="py-2 text-right artha-num">{formatPct(r.maxDd, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Section 3: Live AMFI Total Expense Ratio (TER) Feed */}
      <div className="artha-sheet flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1.5 flex-1 min-w-[260px]">
            <span className="artha-eyebrow">Live AMFI Total Expense Ratio (TER) By AMC</span>
            <BlueprintSelect
              ariaLabel="AMC for TER"
              value={terMfId}
              onChange={setTerMfId}
              options={AMC_AND_SIF_DIRECTORY.filter((a) => a.segment === 'MF' && a.mfId).map((a) => ({
                value: a.mfId!,
                label: a.legalName,
                hint: a.shortName,
              }))}
            />
          </div>
          <button type="button" onClick={loadTer} disabled={loadingTer} className="artha-btn-outline text-xs">
            {loadingTer ? 'Loading TER…' : 'Fetch Official AMFI TER'}
          </button>
        </div>

        {terRows.length > 0 && (
          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-3 artha-eyebrow">Scheme</th>
                  <th className="text-left py-2 pr-3 artha-eyebrow">Category</th>
                  <th className="text-right py-2 pr-3 artha-eyebrow">Regular BER %</th>
                  <th className="text-right py-2 artha-eyebrow">Direct BER %</th>
                </tr>
              </thead>
              <tbody>
                {terRows.map((row, idx) => (
                  <tr key={idx} className="border-b border-[var(--ad-rule)]/50">
                    <td className="py-2 pr-3 font-medium">{row.Scheme_Name}</td>
                    <td className="py-2 pr-3 text-[var(--ad-graphite)]">{row.SchemeCat_Desc}</td>
                    <td className="py-2 pr-3 text-right artha-num">{row.R_BER ?? '—'}%</td>
                    <td className="py-2 text-right artha-num font-semibold text-[var(--ad-positive)]">
                      {row.D_BER ?? '—'}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ResearchDebtPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading Debt research desk…" />}>
      <DebtResearchInner />
    </Suspense>
  );
}
