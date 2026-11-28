'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRightUp,
  Calculator,
  ChartBarTrendUp,
  Clock,
  Command,
  Layers,
  Search,
  SearchStatus,
  Xmark,
} from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { fuzzyFilterSort } from '@/lib/fuzzySearch';
import { RESEARCH_TOOLS_DIRECTORY } from '@/lib/mf/toolsCatalog';
import { readRecentTools, recordRecentTool, type RecentToolEntry } from '@/lib/recentTools';
import { useSchemeContext } from '@/lib/schemeContext';

export interface CommandRouteItem {
  href: string;
  label: string;
  category: string;
  keywords: string;
  supportsScheme?: boolean;
}

export const ALL_WORKBENCH_ROUTES: CommandRouteItem[] = [
  { href: '/', label: 'Workbench Hub', category: 'Hub', keywords: 'home hub overview' },
  { href: '/tools', label: 'All 72 Research Tools Directory', category: 'Hub', keywords: 'tools services directory advisorkhoj sif amfi' },
  { href: '/calculators/sip', label: 'SIP Calculator', category: 'Planning', keywords: 'sip systematic monthly' },
  { href: '/calculators/step-up-sip', label: 'Step-Up SIP', category: 'Planning', keywords: 'step up topup sip' },
  { href: '/calculators/lumpsum', label: 'Lumpsum Calculator', category: 'Planning', keywords: 'lumpsum one time' },
  { href: '/calculators/swp', label: 'SWP Calculator', category: 'Planning', keywords: 'swp withdrawal' },
  { href: '/calculators/stp', label: 'STP Calculator', category: 'Planning', keywords: 'stp transfer profit' },
  { href: '/calculators/goal', label: 'Goal Planner', category: 'Planning', keywords: 'goal inflation reverse sip' },
  { href: '/calculators/elss', label: 'ELSS 80C Tax Saver', category: 'Planning', keywords: 'elss 80c tax lockin' },
  { href: '/calculators/xirr', label: 'XIRR / CAGR Calculator', category: 'Planning', keywords: 'xirr cagr cashflow' },
  { href: '/calculators/cost-of-delay', label: 'Cost of Delay', category: 'Planning', keywords: 'delay opportunity cost' },
  { href: '/quant-lab/backtest', label: 'Historical Backtest (SIP / Lumpsum / SWP / STP)', category: 'Research', keywords: 'backtest nav mfapi stp trailing', supportsScheme: true },
  { href: '/quant-lab/rolling-returns', label: 'Rolling Returns Analyzer', category: 'Research', keywords: 'rolling returns histogram compare', supportsScheme: true },
  { href: '/quant-lab/risk-metrics', label: 'Risk & Drawdown Ratios', category: 'Research', keywords: 'sharpe sortino alpha beta drawdown', supportsScheme: true },
  { href: '/quant-lab/categories', label: 'AMFI Category Quartile Explorer', category: 'Research', keywords: 'amfi categories quartile peer', supportsScheme: true },
  { href: '/portfolio-xray', label: 'Portfolio X-Ray & Overlap Analyzer', category: 'Portfolio', keywords: 'cas pdf overlap correlation vault aes xray', supportsScheme: true },
  { href: '/swp-simulator', label: 'Diversification & Tax-Optimized SWP Simulator', category: 'Portfolio', keywords: 'swp simulator fifo tax ltcg stcg rebalance' },
  ...RESEARCH_TOOLS_DIRECTORY.map((t) => ({
    href: t.href,
    label: t.title,
    category: t.section,
    keywords: t.keywords,
    supportsScheme: t.supportsScheme,
  })),
];

function categoryIcon(category: string) {
  if (category === 'Planning' || category.includes('SIP') || category.includes('Lumpsum')) {
    return Calculator;
  }
  if (category === 'Portfolio' || category === 'Look Up') return SearchStatus;
  if (category === 'Hub' || category === 'Downloads' || category === 'AUM') return Layers;
  return ChartBarTrendUp;
}

export function CommandSwitcher({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
}) {
  const router = useRouter();
  const { activeScheme, buildToolUrl } = useSchemeContext();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [recentTools, setRecentTools] = useState<RecentToolEntry[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  function closeWithFocusRestore() {
    onOpenChange(false);
    setQuery('');
    setActiveIdx(0);
    const prev = prevFocusRef.current;
    prevFocusRef.current = null;
    const target =
      prev && prev.isConnected ? prev : document.getElementById('cmd-trigger');
    setTimeout(() => target?.focus(), 0);
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) {
          onOpenChange(false);
          setQuery('');
          setActiveIdx(0);
          const prev = prevFocusRef.current;
          prevFocusRef.current = null;
          const target =
            prev && prev.isConnected ? prev : document.getElementById('cmd-trigger');
          setTimeout(() => target?.focus(), 0);
        } else {
          prevFocusRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
          onOpenChange(true);
        }
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        onOpenChange(false);
        setQuery('');
        setActiveIdx(0);
        const prev = prevFocusRef.current;
        prevFocusRef.current = null;
        const target =
          prev && prev.isConnected ? prev : document.getElementById('cmd-trigger');
        setTimeout(() => target?.focus(), 0);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (open) {
      if (!prevFocusRef.current && document.activeElement instanceof HTMLElement) {
        prevFocusRef.current = document.activeElement;
      }
      Promise.resolve().then(() => setRecentTools(readRecentTools()));
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const recentItems = useMemo(() => {
    if (query.trim() || recentTools.length === 0) return [] as CommandRouteItem[];
    return recentTools.map((r) => {
      const matched = ALL_WORKBENCH_ROUTES.find((route) => route.href === r.href);
      return (
        matched ?? {
          href: r.href,
          label: r.label,
          category: r.category,
          keywords: '',
        }
      );
    });
  }, [query, recentTools]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) {
      const recentSet = new Set(recentItems.map((r) => r.href));
      return ALL_WORKBENCH_ROUTES.filter((item) => !recentSet.has(item.href));
    }
    return fuzzyFilterSort(ALL_WORKBENCH_ROUTES, q, (item) => [
      item.label,
      item.category,
      item.keywords,
    ]);
  }, [query, recentItems]);

  const combinedResults = useMemo(
    () => [...recentItems, ...filtered],
    [recentItems, filtered],
  );

  function navigateTo(item: CommandRouteItem) {
    recordRecentTool({ href: item.href, label: item.label, category: item.category });
    const targetHref = item.supportsScheme ? buildToolUrl(item.href) : item.href;
    prevFocusRef.current = null;
    onOpenChange(false);
    setQuery('');
    router.push(targetHref);
  }

  return (
    <div
      id="artha-cmd-palette"
      role="dialog"
      aria-modal={open ? 'true' : undefined}
      aria-label="Command Switcher"
      data-open={open ? 'true' : 'false'}
      className={
        open
          ? 'fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-xs pt-16 px-4'
          : 'hidden'
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) closeWithFocusRestore();
      }}
    >
      <div className="w-full max-w-xl bg-[var(--ad-sheet)] border border-[var(--ad-rule)] rounded-xl shadow-2xl overflow-hidden">
        <div className="group flex items-center gap-3 px-4 py-3 border-b border-[var(--ad-rule)] focus-within:border-b-[var(--ad-blue)] transition-colors">
          <Reicon
            icon={Search}
            size={18}
            className="text-[var(--ad-muted)] group-focus-within:text-[var(--ad-blue)] shrink-0 transition-colors"
          />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((idx) =>
                  combinedResults.length > 0 ? (idx + 1) % combinedResults.length : 0,
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((idx) =>
                  combinedResults.length > 0
                    ? (idx - 1 + combinedResults.length) % combinedResults.length
                    : 0,
                );
              } else if (e.key === 'Enter' && combinedResults[activeIdx]) {
                e.preventDefault();
                navigateTo(combinedResults[activeIdx]);
              }
            }}
            placeholder="Fuzzy jump to calculator, quant tool, X-Ray, or simulator…"
            aria-label="Filter tools"
            className="flex-1 bg-transparent border-0 text-sm text-[var(--ad-ink)] placeholder:text-[var(--ad-muted)] outline-none focus:outline-none focus-visible:outline-none min-h-[44px]"
          />
          <button
            type="button"
            onClick={closeWithFocusRestore}
            className="artha-circ"
            aria-label="Close command switcher"
          >
            <Reicon icon={Xmark} size={16} />
          </button>
        </div>

        {activeScheme && (
          <div className="px-4 py-2 bg-[var(--ad-blue-soft)] border-b border-[var(--ad-rule)] flex items-center justify-between gap-2 text-xs">
            <span className="artha-mono text-[var(--ad-blue)] truncate">
              CONTEXT: {activeScheme.schemeName} ({activeScheme.schemeCode})
            </span>
            <span className="artha-mono text-[var(--ad-graphite)] shrink-0">Carried to Research / X-Ray</span>
          </div>
        )}

        <div className="max-h-80 overflow-y-auto p-2">
          {recentItems.length > 0 && (
            <div className="mb-2 pb-2 border-b border-[var(--ad-rule)]">
              <p className="artha-eyebrow text-[10px] px-3 py-1 flex items-center gap-1.5">
                <Reicon icon={Clock} size={11} />
                Recently Viewed
              </p>
              {recentItems.map((item, idx) => {
                const selected = idx === activeIdx;
                return (
                  <button
                    key={`recent-${item.href}`}
                    type="button"
                    onClick={() => navigateTo(item)}
                    onMouseEnter={() => setActiveIdx(idx)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left min-h-[44px] transition-colors ${
                      selected
                        ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)]'
                        : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                    }`}
                  >
                    <Reicon icon={Clock} size={16} className="shrink-0 opacity-75" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{item.label}</p>
                      <p className="artha-mono text-[11px] text-[var(--ad-muted)]">{item.category}</p>
                    </div>
                    {item.supportsScheme && activeScheme && (
                      <span className="artha-pill text-[10px]">+ Scheme</span>
                    )}
                    <Reicon icon={ArrowRightUp} size={15} className="text-[var(--ad-muted)] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}

          {filtered.map((item, i) => {
            const idx = recentItems.length + i;
            const Icon = categoryIcon(item.category);
            const selected = idx === activeIdx;
            return (
              <button
                key={`${item.href}-${item.label}`}
                type="button"
                onClick={() => navigateTo(item)}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left min-h-[44px] transition-colors ${
                  selected
                    ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)]'
                    : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                }`}
              >
                <Reicon icon={Icon} size={18} weight={selected ? 'Filled' : 'Outline'} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{item.label}</p>
                  <p className="artha-mono text-[11px] text-[var(--ad-muted)]">{item.category}</p>
                </div>
                {item.supportsScheme && activeScheme && (
                  <span className="artha-pill text-[10px]">+ Scheme</span>
                )}
                <Reicon icon={ArrowRightUp} size={15} className="text-[var(--ad-muted)] shrink-0" />
              </button>
            );
          })}
          {combinedResults.length === 0 && (
            <p className="text-sm text-center text-[var(--ad-muted)] py-8">
              No workbench routes match &ldquo;{query}&rdquo;
            </p>
          )}
        </div>

        <div className="px-4 py-2 border-t border-[var(--ad-rule)] bg-[var(--ad-paper)] flex items-center justify-between text-[11px] artha-mono text-[var(--ad-muted)]">
          <span className="flex items-center gap-1.5">
            <Reicon icon={Command} size={13} /> Ctrl+K / Cmd+K to toggle · ↑↓ navigate · Enter open
          </span>
          <span>Esc close</span>
        </div>
      </div>
    </div>
  );
}
