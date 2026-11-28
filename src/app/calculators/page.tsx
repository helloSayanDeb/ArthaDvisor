import Link from 'next/link';
import { ArrowRightUp, Calculator } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

const CALCS = [
  { href: '/calculators/sip', label: 'SIP Calculator', desc: 'Systematic Investment Plan returns + inflation-adjusted value' },
  { href: '/calculators/step-up-sip', label: 'Step-Up SIP', desc: 'Annual % or fixed ₹ top-up SIP vs flat SIP comparison' },
  { href: '/calculators/lumpsum', label: 'Lumpsum', desc: 'One-time compounding with real purchasing power adjustment' },
  { href: '/calculators/swp', label: 'SWP', desc: 'Systematic Withdrawal Plan with annual step-up & depletion check' },
  { href: '/calculators/stp', label: 'STP & Profit-STP', desc: 'Liquid-to-Equity transfer including Profit-Transfer STP mode' },
  { href: '/calculators/goal', label: 'Goal Planner', desc: 'Inflation-adjusted target -> Flat SIP, Step-Up SIP & Lumpsum' },
  { href: '/calculators/elss', label: 'ELSS 80C Saver', desc: 'Section 80C tax savings (₹1.5L cap) + 3-year tranche lock-in' },
  { href: '/calculators/xirr', label: 'XIRR / CAGR', desc: 'Newton-Raphson + Brent/bisection irregular cashflow IRR' },
  { href: '/calculators/cost-of-delay', label: 'Cost of Delay', desc: 'Opportunity cost of delaying SIP by 1, 3, or 5 years' },
];

export default function CalculatorsPage() {
  return (
    <div className="p-5 sm:p-8 max-w-4xl mx-auto">
      <p className="artha-eyebrow mb-1.5">(01) // PLANNING SUITE</p>
      <h1 className="artha-display text-3xl sm:text-4xl mb-2">
        <span className="text-[var(--ad-muted)]">Forward</span> Calculators
      </h1>
      <p className="text-sm text-[var(--ad-graphite)] mb-8">
        9 deterministic planning calculators using exact monthly effective compounding.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {CALCS.map((c) => (
          <Link
            key={c.href}
            href={c.href}
            className="artha-sheet group hover:border-[var(--ad-blue)] transition-colors flex flex-col gap-3"
          >
            <div className="w-10 h-10 rounded-lg bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] flex items-center justify-center">
              <Reicon icon={Calculator} size={20} />
            </div>
            <div>
              <h2 className="font-medium text-base mb-1 group-hover:text-[var(--ad-blue)] transition-colors flex items-center gap-1">
                <span>{c.label}</span>
                <Reicon icon={ArrowRightUp} size={14} className="opacity-60 group-hover:opacity-100" />
              </h2>
              <p className="text-xs text-[var(--ad-graphite)] leading-relaxed">{c.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
