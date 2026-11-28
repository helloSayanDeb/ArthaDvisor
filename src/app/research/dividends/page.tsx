'use client';

import { Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { SortableTh } from '@/components/SortableTh';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { CsvExportButton, PrintDossierButton } from '@/features/reports';
import { useSortableTable } from '@/hooks/useSortableTable';
import { useTableKeyboardNav } from '@/hooks/useTableKeyboardNav';

type DividendView = 'history' | 'explorer' | 'compare';

interface AmfiMfEntry {
  mfId: string;
  mfName: string;
}

interface AmfiSchemeOption {
  scheme_id: string;
  scheme_name: string;
}

interface DividendRecord {
  record_date?: string;
  RecordDate?: string;
  nav?: string | number;
  NAV?: string | number;
  dividend?: string | number;
  Dividend?: string | number;
  scheme_name?: string;
  [key: string]: unknown;
}

interface IdcwNavRow {
  schemeCode: number;
  schemeName: string;
  amcName: string;
  category: string;
  latestNav: number;
  latestDate: string;
}

function DividendsInner() {
  const searchParams = useSearchParams();
  const initialView = (searchParams.get('view') as DividendView | null) ?? 'explorer';
  const [view, setView] = useState<DividendView>(initialView);

  // Meta for AMFI dividend API
  const [mfs, setMfs] = useState<AmfiMfEntry[]>([]);
  const [years, setYears] = useState<Array<string | number>>(['All', 2026, 2025, 2024, 2023]);
  const [mfId, setMfId] = useState('53');
  const [schemes, setSchemes] = useState<AmfiSchemeOption[]>([]);
  const [sdId, setSdId] = useState('');
  const [year, setYear] = useState('All');
  const [records, setRecords] = useState<DividendRecord[]>([]);
  const [loadingHist, setLoadingHist] = useState(false);
  const [histError, setHistError] = useState('');

  // Explorer: Live IDCW schemes
  const [idcwQ, setIdcwQ] = useState('');
  const deferredIdcwQ = useDeferredValue(idcwQ);
  const [idcwAmc, setIdcwAmc] = useState('all');
  const [idcwRows, setIdcwRows] = useState<IdcwNavRow[]>([]);
  const [loadingExplorer, setLoadingExplorer] = useState(false);

  // Compare tab
  const [cmpMfB, setCmpMfB] = useState('9');
  const [cmpSchemesB, setCmpSchemesB] = useState<AmfiSchemeOption[]>([]);
  const [cmpSdB, setCmpSdB] = useState('');
  const [cmpRecordsB, setCmpRecordsB] = useState<DividendRecord[]>([]);

  useEffect(() => {
    fetch('/api/amfi/dividends?mode=meta')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (Array.isArray(d?.mfs)) setMfs(d.mfs);
        if (Array.isArray(d?.years)) setYears(d.years);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!mfId) return;
    fetch(`/api/amfi/dividends?mode=schemes&mfId=${encodeURIComponent(mfId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = Array.isArray(d?.schemes) ? d.schemes : [];
        setSchemes(list);
        if (list[0]?.scheme_id) setSdId(String(list[0].scheme_id));
      })
      .catch(() => setSchemes([]));
  }, [mfId]);

  useEffect(() => {
    if (view !== 'compare' || !cmpMfB) return;
    fetch(`/api/amfi/dividends?mode=schemes&mfId=${encodeURIComponent(cmpMfB)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const list = Array.isArray(d?.schemes) ? d.schemes : [];
        setCmpSchemesB(list);
        if (list[0]?.scheme_id) setCmpSdB(String(list[0].scheme_id));
      })
      .catch(() => setCmpSchemesB([]));
  }, [view, cmpMfB]);

  async function fetchIdcwExplorer() {
    setLoadingExplorer(true);
    try {
      const sp = new URLSearchParams({ option: 'idcw', plan: 'Direct', limit: '200' });
      if (idcwQ.trim()) sp.set('q', idcwQ.trim());
      if (idcwAmc !== 'all') sp.set('amc', idcwAmc);
      const res = await fetch(`/api/amfi/nav?${sp.toString()}`);
      const json = await res.json();
      setIdcwRows(json.rows ?? []);
    } catch {
      setIdcwRows([]);
    } finally {
      setLoadingExplorer(false);
    }
  }

  useEffect(() => {
    if (view !== 'explorer') return;
    let active = true;
    const sp = new URLSearchParams({ option: 'idcw', plan: 'Direct', limit: '200' });
    if (idcwAmc !== 'all') sp.set('amc', idcwAmc);
    fetch(`/api/amfi/nav?${sp.toString()}`)
      .then((res) => res.json())
      .then((json) => {
        if (active) setIdcwRows(json.rows ?? []);
      })
      .catch(() => {
        if (active) setIdcwRows([]);
      });
    return () => {
      active = false;
    };
  }, [view, idcwAmc]);

  async function fetchDividendHistory() {
    if (!mfId || !sdId) return;
    setLoadingHist(true);
    setHistError('');
    try {
      const res = await fetch(
        `/api/amfi/dividends?mfId=${encodeURIComponent(mfId)}&sdId=${encodeURIComponent(
          sdId,
        )}&year=${encodeURIComponent(year)}`,
      );
      if (!res.ok) throw new Error(`AMFI returned ${res.status}`);
      const json = await res.json();
      setRecords(Array.isArray(json.records) ? json.records : []);

      if (view === 'compare' && cmpMfB && cmpSdB) {
        const resB = await fetch(
          `/api/amfi/dividends?mfId=${encodeURIComponent(cmpMfB)}&sdId=${encodeURIComponent(
            cmpSdB,
          )}&year=${encodeURIComponent(year)}`,
        );
        const jsonB = resB.ok ? await resB.json() : { records: [] };
        setCmpRecordsB(Array.isArray(jsonB.records) ? jsonB.records : []);
      }
    } catch (e: unknown) {
      setHistError(e instanceof Error ? e.message : 'Failed to fetch AMFI dividend history');
    } finally {
      setLoadingHist(false);
    }
  }

  const filteredIdcwRows = useMemo(() => {
    const q = deferredIdcwQ.trim().toLowerCase();
    if (!q) return idcwRows;
    return idcwRows.filter(
      (r) =>
        r.schemeName.toLowerCase().includes(q) ||
        r.amcName.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        String(r.schemeCode).includes(q),
    );
  }, [idcwRows, deferredIdcwQ]);

  const idcwSortCols = useMemo(
    () => [
      { key: 'schemeCode', getValue: (r: IdcwNavRow) => r.schemeCode },
      { key: 'schemeName', getValue: (r: IdcwNavRow) => r.schemeName },
      { key: 'category', getValue: (r: IdcwNavRow) => r.category },
      { key: 'latestNav', getValue: (r: IdcwNavRow) => r.latestNav },
      { key: 'latestDate', getValue: (r: IdcwNavRow) => r.latestDate },
    ],
    [],
  );

  const { sortedRows: sortedIdcwRows, sort: idcwSort, toggleSort: toggleIdcwSort } =
    useSortableTable(filteredIdcwRows, idcwSortCols);

  const idcwKbNav = useTableKeyboardNav(sortedIdcwRows.length);

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(05.4) // AMFI IDCW &amp; DIVIDEND DESK</p>
          <h1 className="artha-display text-2xl sm:text-3xl">Mutual Fund Dividends (IDCW)</h1>
        </div>
        <PrintDossierButton />
      </div>

      <div className="flex flex-wrap gap-2 mb-6" role="tablist">
        {[
          { id: 'explorer', label: 'Latest IDCW Schemes & Categories' },
          { id: 'history', label: 'AMC & Scheme Historical Dividends' },
          { id: 'compare', label: 'Dividend Comparison of Schemes' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={view === t.id}
            onClick={() => setView(t.id as DividendView)}
            className={`artha-chip text-xs ${view === t.id ? 'active' : ''}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {view === 'explorer' && (
        <div className="flex flex-col gap-5">
          <div className="artha-sheet flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={idcwQ}
              onChange={(e) => setIdcwQ(e.target.value)}
              placeholder="Search IDCW / Dividend schemes…"
              className="artha-input flex-1 min-w-[220px]"
            />
            <BlueprintSelect
              ariaLabel="Filter IDCW AMC"
              value={idcwAmc}
              onChange={setIdcwAmc}
              className="w-72"
              options={[
                { value: 'all', label: 'All AMCs' },
                ...mfs.map((m) => ({ value: m.mfName, label: m.mfName })),
              ]}
            />
            <button type="button" onClick={fetchIdcwExplorer} className="artha-btn">
              Filter IDCW
            </button>
            <span className="artha-mono text-xs text-[var(--ad-muted)]" role="status" aria-live="polite">
              {sortedIdcwRows.length} scheme(s)
            </span>
            <CsvExportButton filename="arthadvisor-idcw-schemes.csv" rows={sortedIdcwRows.map((r) => ({ ...r }))} />
          </div>

          <div className="artha-sheet overflow-x-auto">
            {loadingExplorer ? (
              <SuspenseLoader label="Loading live AMFI IDCW schemes…" />
            ) : (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <SortableTh label="Code" columnKey="schemeCode" sort={idcwSort} onSort={toggleIdcwSort} className="pr-3" />
                    <SortableTh label="IDCW Scheme" columnKey="schemeName" sort={idcwSort} onSort={toggleIdcwSort} className="pr-3" />
                    <SortableTh label="Category" columnKey="category" sort={idcwSort} onSort={toggleIdcwSort} className="pr-3" />
                    <SortableTh label="Latest IDCW NAV" columnKey="latestNav" sort={idcwSort} onSort={toggleIdcwSort} align="right" className="pr-3" />
                    <SortableTh label="Date" columnKey="latestDate" sort={idcwSort} onSort={toggleIdcwSort} align="right" />
                  </tr>
                </thead>
                <tbody {...idcwKbNav.tbodyProps}>
                  {sortedIdcwRows.map((r, idx) => (
                    <tr key={r.schemeCode} {...idcwKbNav.getRowProps(idx)}>
                      <td className="py-2 pr-3 artha-mono text-[var(--ad-muted)]">#{r.schemeCode}</td>
                      <td className="py-2 pr-3">
                        <p className="font-medium">{r.schemeName}</p>
                        <p className="artha-mono text-[10px] text-[var(--ad-muted)]">{r.amcName}</p>
                      </td>
                      <td className="py-2 pr-3 text-[var(--ad-graphite)]">{r.category}</td>
                      <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                        ₹{r.latestNav.toFixed(4)}
                      </td>
                      <td className="py-2 text-right artha-mono text-[var(--ad-muted)]">{r.latestDate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {(view === 'history' || view === 'compare') && (
        <div className="flex flex-col gap-5">
          <div className="artha-sheet grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Mutual Fund AMC (Scheme A)</span>
              <BlueprintSelect
                ariaLabel="Mutual Fund AMC Scheme A"
                value={mfId}
                onChange={setMfId}
                options={mfs.map((m) => ({ value: m.mfId, label: m.mfName }))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Scheme A</span>
              <BlueprintSelect
                ariaLabel="Scheme A"
                value={sdId}
                onChange={setSdId}
                options={schemes.map((s) => ({
                  value: String(s.scheme_id),
                  label: s.scheme_name,
                }))}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Dividend Year</span>
              <BlueprintSelect
                ariaLabel="Dividend Year"
                value={year}
                onChange={setYear}
                options={years.map((y) => ({ value: String(y), label: String(y) }))}
              />
            </div>

            {view === 'compare' && (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="artha-eyebrow">Mutual Fund AMC (Scheme B)</span>
                  <BlueprintSelect
                    ariaLabel="Mutual Fund AMC Scheme B"
                    value={cmpMfB}
                    onChange={setCmpMfB}
                    options={mfs.map((m) => ({ value: m.mfId, label: m.mfName }))}
                  />
                </div>
                <div className="flex flex-col gap-1.5 md:col-span-2">
                  <span className="artha-eyebrow">Scheme B</span>
                  <BlueprintSelect
                    ariaLabel="Scheme B"
                    value={cmpSdB}
                    onChange={setCmpSdB}
                    options={cmpSchemesB.map((s) => ({
                      value: String(s.scheme_id),
                      label: s.scheme_name,
                    }))}
                  />
                </div>
              </>
            )}

            <div className="md:col-span-3 flex items-center gap-3">
              <button type="button" onClick={fetchDividendHistory} disabled={loadingHist} className="artha-btn">
                {loadingHist ? 'Fetching AMFI Dividends…' : 'Load Official Dividend History'}
              </button>
              {records.length > 0 && (
                <CsvExportButton filename="arthadvisor-dividend-history.csv" rows={records} />
              )}
            </div>
            {histError && <p className="text-xs text-[var(--ad-critical)] md:col-span-3">{histError}</p>}
          </div>

          <div className="artha-sheet overflow-x-auto">
            <p className="artha-eyebrow mb-3">AMFI CORPORATE DIVIDEND / IDCW RECORDS ({records.length})</p>
            {records.length > 0 ? (
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    {Object.keys(records[0]).map((col) => (
                      <th key={col} className="text-left py-2 pr-3 artha-eyebrow">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {records.map((rec, i) => (
                    <tr key={i} className="border-b border-[var(--ad-rule)]/50">
                      {Object.keys(records[0]).map((col) => (
                        <td key={col} className="py-2 pr-3 artha-num">
                          {String(rec[col] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-[var(--ad-muted)] py-6 text-center">
                No IDCW payout entries returned for the selected year/scheme (Growth-only or zero-payout periods return empty from AMFI).
              </p>
            )}
          </div>

          {view === 'compare' && (
            <div className="artha-sheet overflow-x-auto">
              <p className="artha-eyebrow mb-3">SCHEME B DIVIDEND RECORDS ({cmpRecordsB.length})</p>
              {cmpRecordsB.length > 0 ? (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      {Object.keys(cmpRecordsB[0]).map((col) => (
                        <th key={col} className="text-left py-2 pr-3 artha-eyebrow">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {cmpRecordsB.map((rec, i) => (
                      <tr key={i} className="border-b border-[var(--ad-rule)]/50">
                        {Object.keys(cmpRecordsB[0]).map((col) => (
                          <td key={col} className="py-2 pr-3 artha-num">
                            {String(rec[col] ?? '—')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-[var(--ad-muted)] py-4 text-center">
                  No Scheme B dividend payouts returned for the chosen filter.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ResearchDividendsPage() {
  return (
    <Suspense fallback={<SuspenseLoader label="Loading Dividends desk…" />}>
      <DividendsInner />
    </Suspense>
  );
}
