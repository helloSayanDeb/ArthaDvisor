'use client';

import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRightUp, Search } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { fuzzyFilterSort } from '@/lib/fuzzySearch';
import {
  RESEARCH_TOOLS_DIRECTORY,
  TOOL_SECTIONS_ORDER,
} from '@/lib/mf/toolsCatalog';

interface CatalogStats {
  totalCatalogSchemes: number;
  activeMfSchemes: number;
  activeSifSchemes: number;
  uniqueActiveFunds: number;
  directGrowthCount: number;
  amcCount: number;
}

export default function ToolsDirectoryPage() {
  const [filter, setFilter] = useState('');
  const deferredFilter = useDeferredValue(filter);
  const [stats, setStats] = useState<CatalogStats | null>(null);

  useEffect(() => {
    fetch('/api/mf/catalog?limit=1')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.stats) setStats(d.stats);
      })
      .catch(() => {});
  }, []);

  const grouped = useMemo(() => {
    const q = deferredFilter.trim();
    const matched = q
      ? fuzzyFilterSort(RESEARCH_TOOLS_DIRECTORY, q, (item) => [
          item.title,
          item.section,
          item.keywords,
        ])
      : RESEARCH_TOOLS_DIRECTORY;
    return TOOL_SECTIONS_ORDER.map((section) => {
      const items = matched.filter((item) => item.section === section);
      return { section, items };
    }).filter((g) => g.items.length > 0);
  }, [deferredFilter]);

  const totalMatchingTools = useMemo(
    () => grouped.reduce((acc, g) => acc + g.items.length, 0),
    [grouped],
  );

  return (
    <div className="p-5 sm:p-8 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
        <div>
          <p className="artha-eyebrow mb-1.5">(00.1) // COMPLETE RESEARCH SUITE</p>
          <h1 className="artha-display text-2xl sm:text-4xl">
            Mutual Fund &amp; SIF Tools Directory
          </h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1">
            All {RESEARCH_TOOLS_DIRECTORY.length} research calculators, monitors, screeners, NAV/SIF tables, AUM, Dividends &amp; Factsheets.
          </p>
        </div>

        <div className="w-full sm:w-80">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ad-muted)] pointer-events-none">
              <Reicon icon={Search} size={16} />
            </span>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter 73 tools (SIF, AUM, PPF, xray)…"
              aria-label="Filter research tools"
              className="artha-input pl-9"
            />
          </div>
          <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1.5" role="status" aria-live="polite">
            Showing {totalMatchingTools} of {RESEARCH_TOOLS_DIRECTORY.length} tools
          </p>
        </div>
      </div>

      {/* Live Universe Coverage Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-7">
        <div className="artha-tile py-3 px-4">
          <p className="artha-eyebrow text-[10px]">UNIQUE ACTIVE FUNDS</p>
          <p className="artha-num text-xl font-semibold text-[var(--ad-blue)]">
            {stats ? stats.uniqueActiveFunds.toLocaleString('en-IN') : '1,880+'}
          </p>
        </div>
        <div className="artha-tile py-3 px-4">
          <p className="artha-eyebrow text-[10px]">DIRECT GROWTH</p>
          <p className="artha-num text-xl font-semibold">
            {stats ? stats.directGrowthCount.toLocaleString('en-IN') : '1,910+'}
          </p>
        </div>
        <div className="artha-tile py-3 px-4">
          <p className="artha-eyebrow text-[10px]">ACTIVE MF + SIF</p>
          <p className="artha-num text-xl font-semibold">
            {stats
              ? `${stats.activeMfSchemes.toLocaleString('en-IN')} + ${stats.activeSifSchemes}`
              : '14,486 + 145'}
          </p>
        </div>
        <div className="artha-tile py-3 px-4">
          <p className="artha-eyebrow text-[10px]">TOTAL INDEXED SCHEMES</p>
          <p className="artha-num text-xl font-semibold">
            {stats ? stats.totalCatalogSchemes.toLocaleString('en-IN') : '38,000+'}
          </p>
        </div>
        <div className="artha-tile py-3 px-4 col-span-2 sm:col-span-1">
          <p className="artha-eyebrow text-[10px]">AMC &amp; SIF HOUSES</p>
          <p className="artha-num text-xl font-semibold text-[var(--ad-positive)]">
            {stats ? stats.amcCount : '75'}
          </p>
        </div>
      </div>

      {/* Directory Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {grouped.map(({ section, items }, idx) => {
          const plateClass =
            idx % 3 === 0 ? 'plate--grid' : idx % 3 === 1 ? 'plate--hatch' : 'plate--dots';
          const btnVariant =
            idx % 3 === 0 ? 'artha-btn-offset' : idx % 3 === 1 ? 'corner' : 'artha-btn-outline';
          return (
          <div key={section} className={`artha-sheet ${plateClass} ${idx % 2 === 0 ? 'frame' : ''} flex flex-col gap-2`}>
            <div className="dim pb-1 mb-1">
              <span className="text-[var(--ad-ink)]">{section}</span>
              <span className="artha-mono text-[10px] text-[var(--ad-blue)]">[{items.length}]</span>
            </div>
            <ul className="flex flex-col">
              {items.map((tool) => (
                <li key={`${section}-${tool.title}`}>
                  <Link
                    href={tool.href}
                    className="flex items-center justify-between gap-2 px-2.5 min-h-[44px] rounded-md text-xs text-[var(--ad-graphite)] hover:text-[var(--ad-ink)] hover:bg-[var(--ad-tile)] transition-colors"
                  >
                    <span>{tool.title}</span>
                    <Reicon icon={ArrowRightUp} size={14} className="text-[var(--ad-muted)] shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
            {items[0] && (
              <div className="pt-2 mt-auto">
                <Link href={items[0].href} className={`${btnVariant} text-xs`}>
                  {btnVariant === 'artha-btn-offset' ? (
                    <>
                      <span>Open {items[0].title}</span>
                      <span className="btn-v">Go</span>
                    </>
                  ) : (
                    <>
                      <span>Open {items[0].title}</span>
                      <Reicon icon={ArrowRightUp} size={13} />
                    </>
                  )}
                </Link>
              </div>
            )}
          </div>
          );
        })}
      </div>
    </div>
  );
}
