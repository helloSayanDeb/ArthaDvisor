'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeft,
  Calculator,
  ChartBarTrendUp,
  Layers,
  Menu,
  Scale,
  Search,
  SearchStatus,
  Xmark,
} from 'reicon-react';
import { BlueprintFooter } from '@/components/BlueprintFooter';
import { ALL_WORKBENCH_ROUTES, CommandSwitcher } from '@/components/CommandSwitcher';
import { ThemeToggleButton } from '@/components/ThemeToggle';
import { BrandMark } from '@/components/icons/BrandMark';
import { Reicon, type IconComponent } from '@/components/icons/Reicon';
import { SuspenseLoader } from '@/components/SuspenseLoader';
import { PrintDossierHeader } from '@/features/reports';
import { useComparisonTray } from '@/lib/comparisonContext';
import { recordRecentTool } from '@/lib/recentTools';
import { useSchemeContext } from '@/lib/schemeContext';

const NAV_ITEMS: Array<{
  section: string;
  icon: IconComponent;
  items: Array<{ href: string; label: string; supportsScheme?: boolean }>;
}> = [
  {
    section: 'Planning',
    icon: Calculator,
    items: [
      { href: '/calculators/sip', label: 'SIP Calculator' },
      { href: '/calculators/step-up-sip', label: 'Step-Up SIP' },
      { href: '/calculators/lumpsum', label: 'Lumpsum' },
      { href: '/calculators/swp', label: 'SWP' },
      { href: '/calculators/stp', label: 'STP & Profit-STP' },
      { href: '/calculators/goal', label: 'Goal Planner' },
      { href: '/calculators/elss', label: 'ELSS 80C' },
      { href: '/calculators/xirr', label: 'XIRR / CAGR' },
      { href: '/calculators/cost-of-delay', label: 'Cost of Delay' },
    ],
  },
  {
    section: 'Research',
    icon: ChartBarTrendUp,
    items: [
      { href: '/quant-lab/backtest', label: 'Historical Backtest', supportsScheme: true },
      { href: '/quant-lab/rolling-returns', label: 'Rolling Returns', supportsScheme: true },
      { href: '/quant-lab/risk-metrics', label: 'Risk Metrics', supportsScheme: true },
      { href: '/quant-lab/categories', label: 'Category Explorer', supportsScheme: true },
    ],
  },
  {
    section: 'AMFI & SIF Suite',
    icon: Layers,
    items: [
      { href: '/tools', label: 'All 72 Research Tools' },
      { href: '/research/performance', label: 'Performance & Periodic' },
      { href: '/research/benchmarks', label: 'Benchmarks · PPF · Liquid' },
      { href: '/research/screener', label: 'Fund Screener & Volatility' },
      { href: '/research/nav', label: 'NAV & SIF Desk' },
      { href: '/research/dividends', label: 'Dividends (IDCW)' },
      { href: '/research/aum', label: 'AUM (AMC & Fund)' },
      { href: '/research/debt', label: 'Debt YTM & Credit' },
      { href: '/research/factsheets', label: 'Fact Sheets (75 AMCs)' },
    ],
  },
  {
    section: 'Portfolio',
    icon: SearchStatus,
    items: [
      { href: '/portfolio-xray', label: 'Portfolio X-Ray', supportsScheme: true },
      { href: '/swp-simulator', label: 'SWP Simulator' },
    ],
  },
];

const MOBILE_BOTTOM_TABS: Array<{
  href: string;
  matchPrefixes: string[];
  label: string;
  icon: IconComponent;
  supportsScheme?: boolean;
}> = [
  {
    href: '/calculators/sip',
    matchPrefixes: ['/calculators'],
    label: 'SIP Calc',
    icon: Calculator,
  },
  {
    href: '/quant-lab/backtest',
    matchPrefixes: ['/quant-lab', '/quant'],
    label: 'Backtest',
    icon: ChartBarTrendUp,
    supportsScheme: true,
  },
  {
    href: '/portfolio-xray',
    matchPrefixes: ['/portfolio-xray', '/xray'],
    label: 'X-Ray',
    icon: SearchStatus,
    supportsScheme: true,
  },
  {
    href: '/tools',
    matchPrefixes: ['/tools', '/research', '/swp-simulator', '/simulator'],
    label: 'All Tools',
    icon: Layers,
  },
];

function getDossierMeta(pathname: string | null): { title: string; subtitle: string } {
  if (!pathname) {
    return { title: 'ArthaDvisor Analytical Dossier', subtitle: 'AMFI Mutual Fund & SIF Research Suite' };
  }
  for (const group of NAV_ITEMS) {
    const match = group.items.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
    if (match) {
      return {
        title: match.label,
        subtitle: `${group.section} · ArthaDvisor Analytical Dossier`,
      };
    }
  }
  return {
    title: 'ArthaDvisor Analytical Dossier',
    subtitle: 'AMFI Mutual Fund & SIF Research Suite',
  };
}

export function BlueprintShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const { activeScheme, setActiveScheme, buildToolUrl } = useSchemeContext();
  const { items: compareItems, setIsOpen: setCompareOpen } = useComparisonTray();
  const menuBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!pathname || pathname === '/') return;
    const match = ALL_WORKBENCH_ROUTES.find(
      (r) => r.href === pathname || (r.href !== '/' && pathname.startsWith(`${r.href}/`)),
    );
    if (match) {
      recordRecentTool({ href: match.href, label: match.label, category: match.category });
    }
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        setTimeout(() => menuBtnRef.current?.focus(), 0);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="flex min-h-screen bg-[var(--ad-paper)] print:block">
      <a href="#main-content" className="artha-skip-link artha-no-print">
        Skip to main content
      </a>

      {open && (
        <div
          className="fixed inset-0 z-20 bg-black/70 backdrop-blur-xs lg:hidden artha-no-print"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Left Architectural Sidebar */}
      <aside
        className={`
          artha-no-print fixed top-0 left-0 h-full w-68 z-30 bg-[var(--ad-paper)] border-r border-[var(--ad-rule)]
          flex flex-col transition-transform duration-200
          ${open ? 'translate-x-0' : '-translate-x-full'}
          lg:translate-x-0 lg:sticky lg:top-0 lg:h-screen lg:z-auto shrink-0
        `}
      >
        <div className="h-16 px-4 border-b border-[var(--ad-rule)] flex items-center gap-2.5 shrink-0">
          <Link href="/" className="flex items-center gap-2.5 min-h-[44px] pr-2">
            <BrandMark size={26} />
            <span className="font-medium tracking-tight text-[var(--ad-ink)]">ArthaDvisor</span>
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="ml-auto lg:hidden artha-circ"
            aria-label="Close navigation menu"
          >
            <Reicon icon={Xmark} size={18} />
          </button>
        </div>

        <div className="px-3 pt-3 pb-2 flex items-center gap-2">
          <Link
            href="/"
            className="artha-btn-outline flex-1 justify-start text-xs px-3"
          >
            <Reicon icon={ArrowLeft} size={14} />
            Workbench Hub
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-6" aria-label="Workbench sections">
          {NAV_ITEMS.map(({ section, icon, items }) => (
            <div key={section} className="mb-5">
              <div className="flex items-center gap-1.5 px-2 mb-1.5">
                <Reicon icon={icon} size={13} className="text-[var(--ad-muted)]" />
                <p className="artha-eyebrow text-[10px]">{section}</p>
              </div>
              {items.map(({ href, label, supportsScheme }) => {
                const active = pathname === href || pathname.startsWith(`${href}/`);
                const targetHref = supportsScheme ? buildToolUrl(href) : href;
                return (
                  <Link
                    key={href}
                    href={targetHref}
                    onClick={() => setOpen(false)}
                    className={`
                      flex items-center gap-2 px-3 min-h-[44px] rounded-md text-sm mb-0.5 transition-colors
                      ${
                        active
                          ? 'bg-[var(--ad-blue-fill)] text-white font-medium'
                          : 'text-[var(--ad-graphite)] hover:bg-[var(--ad-tile)] hover:text-[var(--ad-ink)]'
                      }
                    `}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-[1.5px] bg-white shrink-0"
                      />
                    )}
                    {label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-[var(--ad-rule)] text-[11px] artha-mono text-[var(--ad-muted)] flex items-center gap-2">
          <Reicon icon={Layers} size={14} />
          <span>100% Local Computation</span>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Utility Bar */}
        <header className="artha-no-print sticky top-0 z-10 h-16 border-b border-[var(--ad-rule)] bg-[var(--ad-paper)]/90 backdrop-blur-xs px-4 flex items-center gap-2 sm:gap-3">
          <button
            ref={menuBtnRef}
            type="button"
            onClick={() => setOpen(true)}
            className="lg:hidden artha-circ"
            aria-label="Open navigation menu"
            aria-expanded={open}
          >
            <Reicon icon={Menu} size={18} />
          </button>

          <span className="lg:hidden font-medium text-sm truncate">ArthaDvisor</span>

          {activeScheme && (
            <div className="hidden sm:flex items-center gap-2 bg-[var(--ad-blue-soft)] border border-[var(--ad-blue-border)] rounded-full px-3 py-1 max-w-full">
              <span className="artha-mono text-[11px] text-[var(--ad-blue)] truncate max-w-[200px] md:max-w-xs">
                {activeScheme.schemeName} ({activeScheme.schemeCode})
              </span>
              <button
                type="button"
                onClick={() => setActiveScheme(null)}
                className="min-h-[44px] min-w-[44px] -my-2 -mr-2 flex items-center justify-center text-[var(--ad-blue)] hover:text-[var(--ad-ink)]"
                aria-label="Clear active scheme"
              >
                <Reicon icon={Xmark} size={14} />
              </button>
            </div>
          )}

          <div className="ml-auto flex items-center gap-2 shrink-0">
            {compareItems.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="artha-chip text-xs px-3"
                aria-label={`Open comparison tray (${compareItems.length} pinned)`}
              >
                <Reicon icon={Scale} size={14} />
                <span>Compare ({compareItems.length})</span>
              </button>
            )}

            <ThemeToggleButton />

            <button
              id="cmd-trigger"
              type="button"
              onClick={() => setCmdOpen(true)}
              className="artha-chip shrink-0"
            >
              <Reicon icon={Search} size={15} />
              <span className="hidden sm:inline">Ctrl+K / ⌘K</span>
            </button>
          </div>
        </header>

        <Suspense fallback={<SuspenseLoader />}>
          <main id="main-content" tabIndex={-1} className="flex-1 artha-dots min-w-0 pb-14 outline-none">
            {!pathname?.startsWith('/portfolio-xray') && !pathname?.startsWith('/swp-simulator') && (
              <div className="artha-print-only max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
                <PrintDossierHeader
                  {...getDossierMeta(pathname)}
                  disclosureStamp={activeScheme ? `${activeScheme.schemeName} (${activeScheme.schemeCode})` : undefined}
                />
              </div>
            )}
            {children}
          </main>
        </Suspense>

        <BlueprintFooter />
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="artha-no-print fixed bottom-0 left-0 right-0 z-30 lg:hidden border-t border-[var(--ad-rule)] bg-[var(--ad-paper)]/95 backdrop-blur-xs grid grid-cols-4 px-1 pb-[env(safe-area-inset-bottom)]"
      >
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const isActive = tab.matchPrefixes.some((p) => pathname?.startsWith(p));
          const targetHref = tab.supportsScheme ? buildToolUrl(tab.href) : tab.href;
          return (
            <Link
              key={tab.href}
              href={targetHref}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[52px] py-1.5 text-[10px] artha-mono transition-colors ${
                isActive
                  ? 'text-[var(--ad-blue)] font-semibold'
                  : 'text-[var(--ad-graphite)] hover:text-[var(--ad-ink)]'
              }`}
            >
              <Reicon icon={tab.icon} size={17} weight={isActive ? 'Filled' : 'Outline'} />
              <span className="truncate max-w-full px-1">{tab.label}</span>
            </Link>
          );
        })}
      </nav>

      <CommandSwitcher open={cmdOpen} onOpenChange={setCmdOpen} />
    </div>
  );
}
