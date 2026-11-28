import Link from 'next/link';
import {
  ArrowRightUp,
  ChartBarTrendUp,
  ChartTrend,
  Layers,
  ShieldCheck,
} from 'reicon-react';
import { Reicon, type IconComponent } from '@/components/icons/Reicon';

const TOOLS: Array<{
  href: string;
  icon: IconComponent;
  label: string;
  desc: string;
}> = [
  {
    href: '/quant-lab/backtest',
    icon: ChartBarTrendUp,
    label: 'Historical Backtest & Trailing',
    desc: 'SIP, Lumpsum, SWP, STP & Profit-Transfer STP backtests + 1M–10Y trailing & point-to-point returns.',
  },
  {
    href: '/quant-lab/rolling-returns',
    icon: ChartTrend,
    label: 'Rolling Returns Analyzer',
    desc: '1Y–10Y rolling CAGR curves, distribution histogram & side-by-side peer/benchmark comparison.',
  },
  {
    href: '/quant-lab/risk-metrics',
    icon: ShieldCheck,
    label: 'Risk & Drawdown Ratios',
    desc: 'Sharpe, Sortino, Alpha, Beta, R², Capture ratios, Max Drawdown & underwater recovery chart.',
  },
  {
    href: '/quant-lab/categories',
    icon: Layers,
    label: 'Category Quartile Explorer',
    desc: 'Browse all AMFI categories and rank peer Direct Growth schemes into Q1–Q4 quartiles via live NAV.',
  },
];

export default function QuantLabPage() {
  return (
    <div className="p-5 sm:p-8 max-w-4xl mx-auto">
      <p className="artha-eyebrow mb-1.5">(02) // RESEARCH SUITE</p>
      <h1 className="artha-display text-3xl sm:text-4xl mb-2">
        <span className="text-[var(--ad-muted)]">Historical</span> Quant Lab
      </h1>
      <p className="text-sm text-[var(--ad-graphite)] mb-8">
        Live AMFI NAV histories via MFAPI · All rolling, drawdown &amp; XIRR math runs locally in your browser.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {TOOLS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className="artha-sheet group hover:border-[var(--ad-blue)] transition-colors flex flex-col gap-3"
          >
            <div className="w-11 h-11 rounded-lg bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] flex items-center justify-center">
              <Reicon icon={t.icon} size={22} weight="Outline" />
            </div>
            <div>
              <h2 className="font-medium text-base mb-1 group-hover:text-[var(--ad-blue)] transition-colors flex items-center gap-1.5">
                <span>{t.label}</span>
                <Reicon icon={ArrowRightUp} size={15} className="opacity-60 group-hover:opacity-100" />
              </h2>
              <p className="text-sm text-[var(--ad-graphite)]">{t.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
