'use client';

import { useMemo, useState } from 'react';
import { ArrowRightUp, FileCheck } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';

export default function FactsheetsDirectoryPage() {
  const [q, setQ] = useState('');
  const [segment, setSegment] = useState<'ALL' | 'MF' | 'SIF'>('ALL');

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    return AMC_AND_SIF_DIRECTORY.filter((entry) => {
      if (segment !== 'ALL' && entry.segment !== segment) return false;
      if (!query) return true;
      return (
        entry.legalName.toLowerCase().includes(query) ||
        entry.shortName.toLowerCase().includes(query)
      );
    });
  }, [q, segment]);

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <div className="mb-6">
        <p className="ad-eyebrow mb-1.5">(05.3) // STATUTORY DOWNLOADS &amp; FACTSHEETS</p>
        <h1 className="ad-display text-2xl sm:text-3xl">
          All {AMC_AND_SIF_DIRECTORY.length} AMC &amp; SIF Factsheet Directory
        </h1>
        <p className="text-sm text-[var(--ad-graphite)] mt-1">
          Official monthly factsheets &amp; SEBI statutory portfolio disclosure portals across all Indian Mutual Fund AMCs and SIF houses.
        </p>
      </div>

      <div className="ad-sheet flex flex-wrap items-center gap-3 mb-6">
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search AMC legal name (e.g. SBI, Zerodha, Jio BlackRock, SIF)…"
          className="ad-input flex-1 min-w-[240px]"
        />
        <div className="flex gap-1.5">
          {(['ALL', 'MF', 'SIF'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={segment === s}
              onClick={() => setSegment(s)}
              className="ad-chip text-xs"
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((amc) => (
          <div key={amc.id} className="ad-sheet flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span
                    className={`ad-mono text-[10px] px-2 py-0.5 rounded ${
                      amc.segment === 'SIF'
                        ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] font-medium'
                        : 'bg-[var(--ad-tile)] text-[var(--ad-graphite)]'
                    }`}
                  >
                    {amc.segment}
                  </span>
                  {amc.mfId && (
                    <span className="ad-mono text-[10px] text-[var(--ad-muted)]">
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
              <a
                href={amc.factsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ad-btn-outline text-xs flex-1 justify-between"
              >
                <span>Factsheet</span>
                <Reicon icon={ArrowRightUp} size={14} />
              </a>
              <a
                href={amc.disclosuresUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ad-btn-outline text-xs flex-1 justify-between"
              >
                <span>Portfolio Disclosure</span>
                <Reicon icon={ArrowRightUp} size={14} />
              </a>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
