'use client';

import { Download, FileCheck, Printer } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { exportToCsv } from '@/lib/exportCsv';

export function CsvExportButton({
  filename,
  rows,
  columns,
  label = 'Export CSV',
  disabled,
}: {
  filename: string;
  rows: ReadonlyArray<Record<string, unknown>>;
  columns?: string[];
  label?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => exportToCsv(filename, rows, columns)}
      disabled={disabled || rows.length === 0}
      className="artha-btn-outline text-xs"
    >
      <Reicon icon={Download} size={15} />
      {label}
    </button>
  );
}

export function PrintDossierButton({ label = 'Print / Save PDF' }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="artha-btn-outline text-xs artha-no-print"
    >
      <Reicon icon={Printer} size={15} />
      {label}
    </button>
  );
}

export function PrintDossierHeader({
  title,
  subtitle,
  disclosureStamp,
}: {
  title: string;
  subtitle: string;
  disclosureStamp?: string;
}) {
  return (
    <div className="artha-print-only border-b border-[var(--ad-ink)] pb-4 mb-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="artha-eyebrow">ARTHADVISOR ARCHITECTURAL DOSSIER</p>
          <h1 className="artha-display text-2xl mt-1">{title}</h1>
          <p className="text-xs text-[var(--ad-graphite)] mt-1">{subtitle}</p>
        </div>
        <div className="text-right artha-mono text-[11px] text-[var(--ad-graphite)]">
          <div className="flex items-center justify-end gap-1">
            <Reicon icon={FileCheck} size={13} />
            <span>GENERATED {new Date().toISOString().slice(0, 10)}</span>
          </div>
          {disclosureStamp && <p className="mt-1">{disclosureStamp}</p>}
          <p className="mt-1">Educational analytics · Not SEBI advice</p>
        </div>
      </div>
    </div>
  );
}
