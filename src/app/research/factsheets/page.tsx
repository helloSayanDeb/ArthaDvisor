'use client';

import { useDeferredValue, useMemo, useState } from 'react';
import { ArrowRightUp, Eye, FileCheck, Xmark } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';
import type { AmcDirectoryEntry } from '@/types/mf';

export default function FactsheetsDirectoryPage() {
  const [q, setQ] = useState('');
  const deferredQ = useDeferredValue(q);
  const [segment, setSegment] = useState<'ALL' | 'MF' | 'SIF'>('ALL');
  const [previewAmc, setPreviewAmc] = useState<AmcDirectoryEntry | null>(null);
  const [previewMode, setPreviewMode] = useState<'factsheet' | 'disclosure'>('factsheet');

  const filtered = useMemo(() => {
    const query = deferredQ.trim().toLowerCase();
    return AMC_AND_SIF_DIRECTORY.filter((entry) => {
      if (segment !== 'ALL' && entry.segment !== segment) return false;
      if (!query) return true;
      return (
        entry.legalName.toLowerCase().includes(query) ||
        entry.shortName.toLowerCase().includes(query)
      );
    });
  }, [deferredQ, segment]);

  const activePreviewUrl = previewAmc
    ? previewMode === 'factsheet'
      ? previewAmc.factsheetUrl
      : previewAmc.disclosuresUrl
    : null;

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="mb-6">
        <p className="artha-eyebrow mb-1.5">(05.3) // STATUTORY DOWNLOADS &amp; FACTSHEETS</p>
        <h1 className="artha-display text-2xl sm:text-3xl">
          All {AMC_AND_SIF_DIRECTORY.length} AMC &amp; SIF Factsheet Directory
        </h1>
        <p className="text-sm text-[var(--ad-graphite)] mt-1">
          Official monthly factsheets &amp; SEBI statutory portfolio disclosure portals across all Indian Mutual Fund AMCs and SIF houses.
        </p>
      </div>

      <div className="artha-sheet flex flex-wrap items-center gap-3 mb-6">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search AMC legal name (e.g. SBI, Zerodha, Jio BlackRock, SIF)…"
          aria-label="Search AMC or SIF factsheets"
          className="artha-input flex-1 min-w-[240px]"
        />
        <div className="flex gap-1.5">
          {(['ALL', 'MF', 'SIF'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={segment === s}
              onClick={() => setSegment(s)}
              className="artha-chip text-xs"
            >
              {s}
            </button>
          ))}
        </div>
        <span className="artha-mono text-xs text-[var(--ad-muted)]" role="status" aria-live="polite">
          {filtered.length} AMC(s)
        </span>
      </div>

      <div className={previewAmc ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start' : ''}>
        <div
          className={
            previewAmc
              ? 'lg:col-span-5 grid grid-cols-1 gap-4'
              : 'grid grid-cols-1 md:grid-cols-2 gap-4'
          }
        >
          {filtered.map((amc) => {
            const isSelected = previewAmc?.id === amc.id;
            return (
              <div
                key={amc.id}
                className={`artha-sheet flex flex-col gap-3 ${
                  isSelected ? 'border-[var(--ad-blue)]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`artha-mono text-[10px] px-2 py-0.5 rounded ${
                          amc.segment === 'SIF'
                            ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] font-medium'
                            : 'bg-[var(--ad-tile)] text-[var(--ad-graphite)]'
                        }`}
                      >
                        {amc.segment}
                      </span>
                      {amc.mfId && (
                        <span className="artha-mono text-[10px] text-[var(--ad-muted)]">
                          AMFI ID #{amc.mfId}
                        </span>
                      )}
                    </div>
                    <h2 className="font-medium text-sm text-[var(--ad-ink)]">{amc.legalName}</h2>
                    <p className="text-xs text-[var(--ad-muted)] mt-0.5">{amc.shortName}</p>
                  </div>
                  <Reicon icon={FileCheck} size={18} className="text-[var(--ad-blue)] shrink-0" />
                </div>

                <div className="flex flex-wrap gap-2 mt-auto pt-2 border-t border-[var(--ad-rule)]">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewAmc(amc);
                      setPreviewMode('factsheet');
                    }}
                    className={`artha-btn-outline text-xs flex-1 justify-center ${
                      isSelected && previewMode === 'factsheet'
                        ? 'border-[var(--ad-blue)] text-[var(--ad-blue)]'
                        : ''
                    }`}
                  >
                    <Reicon icon={Eye} size={14} />
                    <span>Preview</span>
                  </button>
                  <a
                    href={amc.factsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="artha-btn-outline text-xs flex-1 justify-between"
                  >
                    <span>Factsheet</span>
                    <Reicon icon={ArrowRightUp} size={14} />
                  </a>
                  <a
                    href={amc.disclosuresUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="artha-btn-outline text-xs flex-1 justify-between"
                  >
                    <span>Disclosure</span>
                    <Reicon icon={ArrowRightUp} size={14} />
                  </a>
                </div>
              </div>
            );
          })}
        </div>

        {previewAmc && activePreviewUrl && (
          <div className="lg:col-span-7 lg:sticky lg:top-20 artha-sheet flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--ad-rule)]">
              <div className="min-w-0">
                <p className="artha-eyebrow text-[10px]">IN-PAGE SANDBOXED PREVIEW</p>
                <h2 className="font-medium text-sm text-[var(--ad-ink)] truncate">
                  {previewAmc.legalName}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-pressed={previewMode === 'factsheet'}
                  onClick={() => setPreviewMode('factsheet')}
                  className="artha-chip text-xs"
                >
                  Factsheet
                </button>
                <button
                  type="button"
                  aria-pressed={previewMode === 'disclosure'}
                  onClick={() => setPreviewMode('disclosure')}
                  className="artha-chip text-xs"
                >
                  Disclosures
                </button>
                <a
                  href={activePreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="artha-btn-outline text-xs px-3"
                >
                  <span>Open Tab</span>
                  <Reicon icon={ArrowRightUp} size={13} />
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewAmc(null)}
                  className="artha-circ"
                  aria-label="Close preview pane"
                >
                  <Reicon icon={Xmark} size={16} />
                </button>
              </div>
            </div>

            <p className="artha-mono text-[11px] text-[var(--ad-muted)] bg-[var(--ad-tile)] px-3 py-2 rounded">
              Note: Some AMC portals enforce <code className="text-[var(--ad-ink)]">X-Frame-Options</code> and block embedding. If the frame remains blank, click <strong>Open Tab</strong> above.
            </p>

            <div className="rounded-lg border border-[var(--ad-rule)] bg-white overflow-hidden h-[540px]">
              <iframe
                key={activePreviewUrl}
                src={activePreviewUrl}
                title={`${previewAmc.shortName} ${previewMode}`}
                sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
                referrerPolicy="no-referrer"
                className="w-full h-full border-0"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
