'use client';

import { Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SortableTh } from '@/components/SortableTh';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { useSortableTable } from '@/hooks/useSortableTable';
import { useTableKeyboardNav } from '@/hooks/useTableKeyboardNav';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';

interface AmcAumRow {
  amcName: string;
  aaumExclFofCrores: number;
  aaumFofCrores: number;
  totalAaumCrores: number;
  activeSchemeCount: number | null;
}

interface SchemeAumGroup {
  category_name?: string;
  scheme_type?: string;
  schemes?: Array<{
    scheme_name?: string;
    scheme_code?: string;
    aaum_excl_fof?: number | string;
    aaum_fof?: number | string;
    total?: number | string;
  }>;
}

function AumInner() {
  const searchParams = useSearchParams();
  const initialView = searchParams.get('view') === 'fund' ? 'fund' : 'amc';
  const [view, setView] = useState<'amc' | 'fund'>(initialView);

  const [financialYears, setFinancialYears] = useState<Array<{ id: number; financial_year: string }>>([]);
  const [periods, setPeriods] = useState<Array<{ id: number; period: string }>>([]);
  const [fyId, setFyId] = useState<number>(2);
  const [periodId, setPeriodId] = useState<number>(1);
  const [periodLabel, setPeriodLabel] = useState('');
  const [rows, setRows] = useState<AmcAumRow[]>([]);
  const [amcQuery, setAmcQuery] = useState('');
  const deferredAmcQuery = useDeferredValue(amcQuery);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Schemewise state
  const [selectedMfId, setSelectedMfId] = useState('22'); // SBI default
  const [schemeGroups, setSchemeGroups] = useState<SchemeAumGroup[]>([]);
  const [loadingScheme, setLoadingScheme] = useState(false);

  async function loadAmcAum(nextFy?: number, nextPer?: number) {
    setLoading(true);
    setError('');
    try {
      const sp = new URLSearchParams();
      if (nextFy) sp.set('fyId', String(nextFy));
      if (nextPer) sp.set('periodId', String(nextPer));
      const res = await fetch(`/api/amfi/aum?${sp.toString()}`);
      if (!res.ok) throw new Error(`AMFI AUM error (${res.status})`);
      const json = await res.json();
      setFinancialYears(json.financialYears ?? []);
      setPeriods(json.periods ?? []);
      setFyId(json.selectedFyId ?? 2);
      setPeriodId(json.selectedPeriodId ?? 1);
      setPeriodLabel(json.selectedPeriodLabel ?? '');
      setRows(json.rows ?? []);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load AMFI AUM');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAmcAum();
    });
    return () => {
      active = false;
    };
  }, []);

  async function loadSchemewiseAum(mfId: string, fy: number, per: number) {
    setLoadingScheme(true);
    try {
      const res = await fetch(
        `/api/amfi/aum?mode=schemewise&mfId=${encodeURIComponent(mfId)}&type=Categorywise&fyId=${fy}&periodId=${per}`,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const rawData = Array.isArray(json?.data) ? json.data : [];
      setSchemeGroups(rawData);
    } catch {
      setSchemeGroups([]);
    } finally {
      setLoadingScheme(false);
    }
  }

  useEffect(() => {
    if (view !== 'fund') return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSchemewiseAum(selectedMfId, fyId, periodId);
    });
    return () => {
      active = false;
    };
  }, [view, selectedMfId, fyId, periodId]);

  const totalIndustryCrores = useMemo(
    () => rows.reduce((s, r) => s + r.totalAaumCrores, 0),
    [rows],
  );

  const filteredAmcRows = useMemo(() => {
    const q = deferredAmcQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.amcName.toLowerCase().includes(q));
  }, [rows, deferredAmcQuery]);

  const aumSortCols = useMemo(
    () => [
      { key: 'amcName', getValue: (r: AmcAumRow) => r.amcName },
      { key: 'aaumExclFofCrores', getValue: (r: AmcAumRow) => r.aaumExclFofCrores },
      { key: 'aaumFofCrores', getValue: (r: AmcAumRow) => r.aaumFofCrores },
      { key: 'totalAaumCrores', getValue: (r: AmcAumRow) => r.totalAaumCrores },
    ],
    [],
  );

  const { sortedRows: sortedAmcRows, sort: aumSort, toggleSort: toggleAumSort } =
    useSortableTable(filteredAmcRows, aumSortCols, { key: 'totalAaumCrores', dir: 'desc' });

  const aumKbNav = useTableKeyboardNav(sortedAmcRows.length);

  const mfEntriesWithId = useMemo(
    () => AMC_AND_SIF_DIRECTORY.filter((a) => a.segment === 'MF' && a.mfId),
    [],
  );

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.2) // AMFI QUARTERLY AAUM</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Mutual Fund AUM Explorer</h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1">
            Official AMFI Average Assets Under Management (AAUM) in ₹ Crores {periodLabel ? `· ${periodLabel}` : ''}
          </p>
        </div>
        <PrintDossierButton />
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={view === 'amc'}
          onClick={() => setView('amc')}
          className={`artha-chip text-xs ${view === 'amc' ? 'active' : ''}`}
        >
          Mutual Fund AUM By AMC
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === 'fund'}
          onClick={() => setView('fund')}
          className={`artha-chip text-xs ${view === 'fund' ? 'active' : ''}`}
        >
          Mutual Fund AUM By Fund / Scheme
        </button>
      </div>

      <div className="artha-sheet flex flex-wrap items-end gap-4 mb-6">
        <div className="flex flex-col gap-1.5 w-60">
          <span className="artha-eyebrow">Financial Year</span>
          <BlueprintSelect
            ariaLabel="Financial Year"
            value={String(fyId)}
            onChange={(val) => {
              const v = Number(val);
              setFyId(v);
              loadAmcAum(v, 1);
            }}
            options={
              financialYears.length > 0
                ? financialYears.map((fy) => ({
                    value: String(fy.id),
                    label: fy.financial_year,
                  }))
                : [{ value: String(fyId), label: 'Loading FY…' }]
            }
          />
        </div>

        {periods.length > 0 && (
          <div className="flex flex-col gap-1.5 w-60">
            <span className="artha-eyebrow">Quarter</span>
            <BlueprintSelect
              ariaLabel="Quarter"
              value={String(periodId)}
              onChange={(val) => {
                const p = Number(val);
                setPeriodId(p);
                loadAmcAum(fyId, p);
              }}
              options={periods.map((p) => ({
                value: String(p.id),
                label: p.period,
              }))}
            />
          </div>
        )}

        {view === 'fund' && (
          <div className="flex flex-col gap-1.5 flex-1 min-w-[260px]">
            <span className="artha-eyebrow">AMC House</span>
            <BlueprintSelect
              ariaLabel="AMC House"
              value={selectedMfId}
              onChange={setSelectedMfId}
              options={mfEntriesWithId.map((a) => ({
                value: a.mfId!,
                label: a.legalName,
                hint: a.shortName,
              }))}
            />
          </div>
        )}
      </div>

      {error && <p className="text-sm text-[var(--ad-critical)] mb-4">{error}</p>}

      {view === 'amc' && (
        <>
          {loading ? (
            <SuspenseLoader label="Fetching official AMFI AAUM…" />
          ) : (
            <div className="flex flex-col gap-6">
              <BlueprintChartFrame
                title={`Top 15 AMCs by AAUM (₹ Crores) — Total Industry ₹${Math.round(
                  totalIndustryCrores,
                ).toLocaleString('en-IN')} Cr`}
                chartType="bar"
                yAxisFormat="number"
                csvFilename="arthadvisor-amc-aum.csv"
                data={rows.slice(0, 15).map((r) => ({
                  label: r.amcName.replace(/\s*Mutual Fund/i, '').slice(0, 16),
                  aumCrores: r.totalAaumCrores,
                }))}
                series={[{ key: 'aumCrores', name: 'Total AAUM (₹ Cr)', color: 'var(--ad-blue)' }]}
              />

              <div className="artha-sheet artha-table-scroll overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <p className="artha-eyebrow" role="status" aria-live="polite">
                    ALL AMCs QUARTERLY AAUM ({sortedAmcRows.length} HOUSES)
                  </p>
                  <div className="flex flex-wrap items-center gap-2 artha-no-print">
                    <input
                      type="text"
                      value={amcQuery}
                      onChange={(e) => setAmcQuery(e.target.value)}
                      placeholder="Filter AMC name…"
                      aria-label="Filter AMC name"
                      className="artha-input text-xs w-48"
                    />
                    <CsvExportButton
                      filename="arthadvisor-amc-aum-full.csv"
                      rows={sortedAmcRows.map((r) => ({ ...r }))}
                    />
                  </div>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      <th className="text-left py-2 pr-3 artha-eyebrow">#</th>
                      <SortableTh label="Mutual Fund AMC" columnKey="amcName" sort={aumSort} onSort={toggleAumSort} className="pr-3" />
                      <SortableTh label="AAUM Excl FoF (₹ Cr)" columnKey="aaumExclFofCrores" sort={aumSort} onSort={toggleAumSort} align="right" className="pr-3" />
                      <SortableTh label="Domestic FoF (₹ Cr)" columnKey="aaumFofCrores" sort={aumSort} onSort={toggleAumSort} align="right" className="pr-3" />
                      <SortableTh label="Total AAUM (₹ Cr)" columnKey="totalAaumCrores" sort={aumSort} onSort={toggleAumSort} align="right" className="pr-3" />
                      <th className="text-right py-2 artha-eyebrow">Market Share</th>
                    </tr>
                  </thead>
                  <tbody {...aumKbNav.tbodyProps}>
                    {sortedAmcRows.map((r, i) => {
                      const share =
                        totalIndustryCrores > 0
                          ? (r.totalAaumCrores / totalIndustryCrores) * 100
                          : 0;
                      return (
                        <tr key={r.amcName} {...aumKbNav.getRowProps(i)}>
                          <td className="py-2 pr-3 artha-mono text-[var(--ad-muted)]">{i + 1}</td>
                          <td className="py-2 pr-3 font-medium">{r.amcName}</td>
                          <td className="py-2 pr-3 text-right artha-num">
                            {r.aaumExclFofCrores.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                          </td>
                          <td className="py-2 pr-3 text-right artha-num">
                            {r.aaumFofCrores.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                          </td>
                          <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                            {r.totalAaumCrores.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                          </td>
                          <td className="py-2 text-right artha-num text-[var(--ad-graphite)]">
                            {share.toFixed(2)}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {view === 'fund' && (
        <div className="artha-sheet artha-table-scroll overflow-x-auto">
          {loadingScheme ? (
            <SuspenseLoader label="Fetching AMFI Scheme-wise AAUM…" />
          ) : schemeGroups.length > 0 ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[var(--ad-rule)]">
                  <th className="text-left py-2 pr-4 font-medium text-[var(--ad-muted)]">Category</th>
                  <th className="text-left py-2 pr-4 font-medium text-[var(--ad-muted)]">Scheme Name</th>
                  <th className="text-left py-2 pr-4 font-medium text-[var(--ad-muted)]">AMFI Code</th>
                  <th className="text-right py-2 font-medium text-[var(--ad-muted)]">Avg AUM (₹ Cr)</th>
                </tr>
              </thead>
              <tbody>
                {schemeGroups.slice(0, 200).map((row, idx) => {
                  const r = row as Record<string, unknown>;
                  const cat = String(r.SchemeCat_Desc ?? r.category ?? '—');
                  const name = String(r.SchemeNAVName ?? r.schemeName ?? r.SchemeName ?? '—');
                  const code = String(r.AMFI_Code ?? r.amfiCode ?? '—');
                  const rawAum = r.AverageAumForTheMonth ?? r.avgAum ?? r.aum;
                  const numAum = typeof rawAum === 'number' ? rawAum : Number(rawAum);
                  return (
                    <tr key={`${code}-${idx}`} className="border-b border-[var(--ad-rule)]/60 hover:bg-[var(--ad-tile)]">
                      <td className="py-2 pr-4 text-[var(--ad-muted)]">{cat}</td>
                      <td className="py-2 pr-4 font-medium text-[var(--ad-ink)]">{name}</td>
                      <td className="py-2 pr-4 artha-mono text-[var(--ad-graphite)]">{code}</td>
                      <td className="py-2 text-right artha-num">
                        {Number.isFinite(numAum) ? `₹${numAum.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : String(rawAum ?? '—')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-[var(--ad-muted)] py-8 text-center">
              AMFI did not publish individual scheme-wise JSON rows for this quarter/filter; select another quarter or FY above.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function ResearchAumPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading AUM Explorer…" />}>
      <AumInner />
    </Suspense>
  );
}
