'use client';

import { useMemo, type ChangeEvent } from 'react';
import { CheckCircle, Download, FileText, Trash, Upload } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import {
  exportPortfolioHoldingsCsv,
  parsePortfolioCsv,
  parsePortfolioJson,
} from '@/features/portfolio-xray/helpers/portfolioImportExport';
import { formatInr } from '@/lib/formatters';
import type { PortfolioHoldingItem } from '@/types/portfolio';

const CSV_TEMPLATE_HOLDINGS: PortfolioHoldingItem[] = [
  {
    id: 'tpl-122639',
    folioNumber: '12345678/90',
    schemeCode: 122639,
    isin: 'INF879O01027',
    schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    amcName: 'PPFAS Mutual Fund',
    planType: 'Direct',
    category: 'Equity Scheme - Flexi Cap Fund',
    units: 2800,
    nav: 89.0,
    navDate: '2026-10-31',
    costValue: 205000,
    marketValue: 249200,
    xirrPct: 16.4,
    transactions: [],
  },
  {
    id: 'tpl-120716',
    folioNumber: '33445566/01',
    schemeCode: 120716,
    isin: 'INF789F01XA0',
    schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    amcName: 'UTI Mutual Fund',
    planType: 'Direct',
    category: 'Other Scheme - Index Funds',
    units: 1100,
    nav: 165.4,
    navDate: '2026-10-31',
    costValue: 160000,
    marketValue: 181940,
    xirrPct: 13.2,
    transactions: [],
  },
];

const SIMPLE_SAMPLE_CSV = [
  'schemeCode,schemeName,planType,costValue,marketValue',
  '122639,"Parag Parikh Flexi Cap Fund - Direct Plan - Growth",Direct,205000,249200',
  '118989,"HDFC Flexi Cap Fund - Direct Plan - Growth",Direct,185000,225000',
  '120716,"UTI Nifty 50 Index Fund - Direct Plan - Growth",Direct,160000,181940',
].join('\n');

export function ImportPortfolioTab({
  importText,
  onChangeText,
  onImportFile,
  onImportPayload,
}: {
  importText: string;
  onChangeText: (text: string) => void;
  onImportFile: (e: ChangeEvent<HTMLInputElement>) => void;
  onImportPayload: () => void;
}) {
  const preview = useMemo(() => {
    const trimmed = importText.trim();
    if (!trimmed) return null;
    try {
      const parsed =
        trimmed.startsWith('{') || trimmed.startsWith('[')
          ? { format: 'JSON' as const, data: parsePortfolioJson(trimmed) }
          : { format: 'CSV' as const, data: parsePortfolioCsv(trimmed) };
      const totalVal = parsed.data.holdings.reduce((s, h) => s + h.marketValue, 0);
      return {
        ok: true as const,
        format: parsed.format,
        count: parsed.data.holdings.length,
        totalVal,
      };
    } catch (err) {
      return {
        ok: false as const,
        message: err instanceof Error ? err.message : 'Unable to preview import rows.',
      };
    }
  }, [importText]);

  function handleDownloadTemplate() {
    exportPortfolioHoldingsCsv(CSV_TEMPLATE_HOLDINGS);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="artha-eyebrow">BULK SPREADSHEET (CSV) OR BACKUP JSON IMPORT</p>
          <p className="text-xs text-[var(--ad-graphite)] mt-1">
            Paste rows from Excel/Google Sheets or upload a saved `.csv` / `.json` portfolio export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeText(SIMPLE_SAMPLE_CSV)}
            className="artha-chip text-xs"
          >
            <Reicon icon={FileText} size={13} />
            Insert Sample CSV
          </button>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="artha-chip text-xs"
          >
            <Reicon icon={Download} size={13} />
            Download CSV Template
          </button>
          <label className="artha-btn-outline text-xs cursor-pointer">
            <Reicon icon={Upload} size={14} />
            Upload .csv / .json
            <input
              type="file"
              accept=".csv,.json,text/csv,application/json"
              onChange={onImportFile}
              className="artha-sr"
            />
          </label>
          {importText.trim().length > 0 && (
            <button
              type="button"
              onClick={() => onChangeText('')}
              className="artha-chip text-xs text-[var(--ad-muted)]"
            >
              <Reicon icon={Trash} size={13} />
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Friendly column format pill guide */}
      <div className="artha-tile p-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] artha-mono">
        <span className="text-[var(--ad-ink)]">
          Required columns: <code className="text-[var(--ad-blue)]">schemeName</code>,{' '}
          <code className="text-[var(--ad-blue)]">marketValue</code> (or{' '}
          <code className="text-[var(--ad-blue)]">units</code>)
        </span>
        <span className="text-[var(--ad-muted)]">
          Optional: <code>schemeCode, costValue, planType, folioNumber, isin</code>
        </span>
      </div>

      <textarea
        rows={5}
        value={importText}
        onChange={(e) => onChangeText(e.target.value)}
        placeholder={SIMPLE_SAMPLE_CSV}
        aria-label="Paste CSV or JSON portfolio rows"
        className="artha-input font-mono text-xs min-h-[124px]"
      />

      {/* Live pre-load validation preview & CTA */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs artha-mono">
          {!preview && (
            <span className="text-[var(--ad-muted)]">
              Tip: Click &ldquo;Insert Sample CSV&rdquo; above to see an instant working example.
            </span>
          )}
          {preview?.ok && (
            <span className="inline-flex items-center gap-1.5 text-[var(--ad-positive)]">
              <Reicon icon={CheckCircle} size={14} />
              <span>
                Detected {preview.format} · {preview.count} fund(s) · Market Value{' '}
                {formatInr(preview.totalVal)} ready
              </span>
            </span>
          )}
          {preview && !preview.ok && (
            <span className="text-[var(--ad-warning)]">{preview.message}</span>
          )}
        </div>

        <button
          type="button"
          onClick={onImportPayload}
          disabled={!importText.trim()}
          className="artha-btn text-xs"
        >
          <Reicon icon={Upload} size={14} />
          Load Imported Portfolio
        </button>
      </div>
    </div>
  );
}
