import Link from 'next/link';
import {
  ArrowRightUp,
  Calculator,
  ChartBarTrendUp,
  Layers,
  SearchStatus,
} from 'reicon-react';
import { BlueprintFooter } from '@/components/BlueprintFooter';
import { BlueprintHeroActions, BlueprintHeroCanvas } from '@/components/BlueprintHeroCanvas';
import { ThemeToggleButton } from '@/components/ThemeToggle';
import { BrandMark } from '@/components/icons/BrandMark';
import { Reicon, type IconComponent } from '@/components/icons/Reicon';

const PILLARS: Array<{
  num: string;
  href: string;
  icon: IconComponent;
  label: string;
  desc: string;
  tags: string[];
}> = [
  {
    num: '01',
    href: '/calculators',
    icon: Calculator,
    label: 'Planning Calculators',
    desc: 'Deterministic SIP, Step-Up SIP, Lumpsum, SWP, Profit-STP, inflation-adjusted Goal Planner, ELSS 80C, XIRR & Cost-of-Delay.',
    tags: ['9 Tools', 'Instant Schedule'],
  },
  {
    num: '02',
    href: '/quant-lab',
    icon: ChartBarTrendUp,
    label: 'Historical Quant Lab',
    desc: 'Live MFAPI NAV backtests, multi-fund Rolling Returns & histograms, Sharpe/Sortino/MaxDD/Alpha/Beta, and AMFI Category Quartiles.',
    tags: ['Live AMFI', 'Rolling CAGR'],
  },
  {
    num: '03',
    href: '/portfolio-xray',
    icon: SearchStatus,
    label: 'Portfolio X-Ray',
    desc: '100% browser-local CAMS/KFintech CAS PDF parser in AES-GCM ephemeral sessionStorage, stock overlap matrix & live NAV correlation.',
    tags: ['AES-GCM 6h', 'SEBI Overlap'],
  },
  {
    num: '04',
    href: '/swp-simulator',
    icon: Layers,
    label: 'SWP & Tax Simulator',
    desc: 'Multi-bucket allocation, FIFO lot accounting, Indian FY 2024–26 capital gains rules, annual rebalancing & local portfolio auditor.',
    tags: ['FIFO Tax', 'Print Dossier'],
  },
];

export default function HomePage() {
  return (
    <div className="min-h-screen artha-dots flex flex-col">
      <a href="#main-content" className="artha-skip-link artha-no-print">
        Skip to main content
      </a>

      {/* Header */}
      <header className="artha-no-print sticky top-0 z-20 border-b border-[var(--ad-rule)] bg-[var(--ad-paper)]/90 backdrop-blur-xs px-5 sm:px-8 py-3.5 flex items-center gap-3 flex-wrap">
        <Link href="/" className="flex items-center gap-2.5 min-h-[44px]">
          <BrandMark size={28} />
          <span className="font-medium text-lg tracking-tight text-[var(--ad-ink)]">
            ArthaDvisor
          </span>
        </Link>
        <nav className="hidden md:flex items-center gap-2 ml-4" aria-label="Quick navigation">
          <Link href="/" className="artha-chip active text-xs" aria-current="page">
            Overview
          </Link>
          <Link href="/tools" className="artha-chip text-xs">
            All 72 Tools
          </Link>
          <Link href="/calculators" className="artha-chip text-xs">
            Calculators
          </Link>
          <Link href="/quant-lab" className="artha-chip text-xs">
            Quant Lab
          </Link>
          <Link href="/research/screener" className="artha-chip text-xs">
            Screener &amp; SIF
          </Link>
          <Link href="/portfolio-xray" className="artha-chip text-xs">
            Portfolio X-Ray
          </Link>
          <Link href="/swp-simulator" className="artha-chip text-xs">
            SWP Simulator
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggleButton />
          <span className="artha-pill">v2.0 · Open Source</span>
        </div>
      </header>

      {/* Architectural Hero */}
      <main id="main-content" tabIndex={-1} className="flex-1 w-full max-w-[1280px] mx-auto px-5 sm:px-8 py-10 sm:py-14 outline-none">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center mb-14">
          <div className="lg:col-span-7 flex flex-col gap-5">
            <p className="artha-eyebrow">(00) // QUANTITATIVE INDIAN MUTUAL FUND WORKBENCH</p>
            <h1 className="artha-display text-4xl sm:text-6xl leading-[1.02]">
              <span className="text-[var(--ad-muted)]">Research-grade</span> mutual fund planning,
              built like a blueprint.
            </h1>
            <p className="text-[17px] leading-[1.65] text-[var(--ad-ink)]/75 max-w-2xl">
              Live AMFI &amp; MFAPI NAV histories, 100% browser-local CAS decryption inside an
              AES-GCM encrypted ephemeral vault, SEBI monthly stock overlap, and FY 2024–26
              FIFO capital gains simulation — zero logins, zero data leaks.
            </p>
            <BlueprintHeroActions />
          </div>

          <div className="lg:col-span-5">
            <BlueprintHeroCanvas />
          </div>
        </div>

        {/* Four Pillars Grid */}
        <section aria-labelledby="pillars-heading">
          <div className="flex items-center justify-between mb-5 flex-wrap gap-2">
            <div>
              <p className="artha-eyebrow">(01–04) // INTEGRATED WORKBENCH SHEETS</p>
              <h2 id="pillars-heading" className="artha-display text-2xl sm:text-3xl mt-1">
                Four precision instruments
              </h2>
            </div>
            <span className="artha-mono text-xs text-[var(--ad-muted)]">
              DETERMINISTIC TS · ZERO LLM MATH
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {PILLARS.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="artha-sheet group flex flex-col gap-4 hover:border-[var(--ad-blue)] transition-colors"
              >
                <div className="flex items-center justify-between">
                  <span className="artha-mono text-xs text-[var(--ad-muted)]">
                    NO. {p.num} / 04
                  </span>
                  <div className="flex items-center gap-2">
                    {p.tags.map((tag) => (
                      <span
                        key={tag}
                        className="artha-mono text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--ad-tile)] text-[var(--ad-graphite)]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-lg bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] flex items-center justify-center shrink-0">
                    <Reicon icon={p.icon} size={24} weight="Outline" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-lg text-[var(--ad-ink)] group-hover:text-[var(--ad-blue)] transition-colors flex items-center gap-1.5">
                      <span>{p.label}</span>
                      <Reicon
                        icon={ArrowRightUp}
                        size={16}
                        className="opacity-60 group-hover:opacity-100"
                      />
                    </h3>
                    <p className="text-sm text-[var(--ad-ink)]/70 leading-relaxed mt-1">
                      {p.desc}
                    </p>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>

      <BlueprintFooter />
    </div>
  );
}
