'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUp } from 'reicon-react';
import { BrandMark } from '@/components/icons/BrandMark';
import { Reicon } from '@/components/icons/Reicon';

export function BlueprintFooter() {
  const svgWrapRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = svgWrapRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(el);

    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = (ev: MediaQueryListEvent) => {
      if (!ev.matches) return;
      for (const node of el.querySelectorAll('.artha-st')) {
        if (typeof node.getAnimations === 'function') {
          for (const anim of node.getAnimations()) {
            anim.cancel();
          }
        }
      }
    };
    mql.addEventListener('change', onMotionChange);

    return () => {
      observer.disconnect();
      mql.removeEventListener('change', onMotionChange);
    };
  }, []);

  function scrollToTop() {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = prefersReduced ? 'auto' : 'smooth';
    window.scrollTo({ top: 0, behavior });
    const mainEl = document.querySelector('main');
    if (mainEl && mainEl.scrollTop > 0) {
      mainEl.scrollTo({ top: 0, behavior });
    }
  }

  return (
    <footer className="artha-no-print bg-[var(--ad-footer-bg)] border-t border-[var(--ad-rule)] text-[var(--ad-ink)] px-5 sm:px-8 pt-10 pb-24 lg:pb-8 mt-auto">
      <div className="max-w-7xl mx-auto flex flex-col gap-8">
        {/* Animated Financial Moving-Average & Yield Elevation (Linework SVG) */}
        <div
          ref={svgWrapRef}
          className="rounded-lg border border-[var(--ad-rule)]/70 bg-[var(--ad-paper)]/60 p-4 sm:p-5 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="artha-eyebrow text-[10px]">
              (FIG. F1) // NAV TRAJECTORY · 200-DMA MOVING AVERAGE · SIP COMPOUNDING
            </span>
            <span className="artha-mono text-[10px] text-[var(--ad-blue)]">
              200-DMA +14.2% CAGR · MAX DD -8.4% · SHARPE 1.38
            </span>
          </div>

          <svg
            viewBox="0 0 960 132"
            role="img"
            aria-label="Animated mutual fund NAV price path, 200-DMA moving average, and drawdown elevation"
            className="w-full h-auto block select-none"
            style={{ ['--ad-dur-draw' as string]: '1200ms' }}
          >
            <defs>
              <pattern
                id="artha-footer-hatch"
                width="8"
                height="8"
                patternTransform="rotate(45 0 0)"
                patternUnits="userSpaceOnUse"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="8"
                  stroke="var(--ad-blue)"
                  strokeOpacity="0.20"
                  strokeWidth="1"
                />
              </pattern>
            </defs>

            {/* Horizontal yield datum levels */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 106 L 936 106"
              fill="none"
              stroke="var(--ad-rule)"
              strokeWidth="1"
              style={{ ['--ad-delay' as string]: '0ms' }}
            />
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 64 L 936 64 M 46 24 L 936 24"
              fill="none"
              stroke="var(--ad-rule)"
              strokeOpacity="0.4"
              strokeWidth="0.7"
              strokeDasharray="2 4"
              style={{ ['--ad-delay' as string]: '40ms' }}
            />

            {/* Vertical horizon ticks */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 14 L 46 106 M 224 20 L 224 106 M 402 20 L 402 106 M 580 20 L 580 106 M 758 20 L 758 106 M 936 14 L 936 106"
              fill="none"
              stroke="var(--ad-rule)"
              strokeOpacity="0.55"
              strokeWidth="0.75"
              strokeDasharray="3 3"
              style={{ ['--ad-delay' as string]: '70ms' }}
            />

            {/* Hatched compounding area under 200-DMA */}
            <path
              d="M 46 106 L 46 94 C 180 89, 320 77, 480 64 C 640 50, 790 36, 936 22 L 936 106 Z"
              fill="url(#artha-footer-hatch)"
            />

            {/* Volatile NAV price path */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 95 L 92 88 L 136 93 L 182 79 L 224 85 L 272 71 L 318 82 L 362 63 L 402 68 L 448 54 L 494 64 L 540 46 L 580 52 L 628 38 L 676 47 L 724 31 L 758 37 L 806 23 L 852 30 L 896 17 L 936 20"
              fill="none"
              stroke="var(--ad-ink-drawing)"
              strokeOpacity="0.68"
              strokeWidth="1.2"
              style={{ ['--ad-delay' as string]: '100ms' }}
            />

            {/* Smooth 200-DMA Moving Average in Electric Blue */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 94 C 180 89, 320 77, 480 64 C 640 50, 790 36, 936 22"
              fill="none"
              stroke="var(--ad-blue)"
              strokeWidth="1.9"
              style={{ ['--ad-delay' as string]: '130ms' }}
            />

            {/* Benchmark baseline */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 46 100 C 260 93, 580 76, 936 56"
              fill="none"
              stroke="var(--ad-muted)"
              strokeOpacity="0.55"
              strokeWidth="0.9"
              strokeDasharray="4 4"
              style={{ ['--ad-delay' as string]: '160ms' }}
            />

            {/* Drawdown trough callout (-8.4% DD) */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 318 82 L 318 98"
              fill="none"
              stroke="var(--ad-blue)"
              strokeOpacity="0.7"
              strokeWidth="0.85"
              style={{ ['--ad-delay' as string]: '190ms' }}
            />
            <circle cx="318" cy="82" r="2.2" fill="var(--ad-ink)" />
            <text x="323" y="96" fill="var(--ad-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
              -8.4% DD
            </text>

            {/* 200-DMA callout leader */}
            <path
              className={inView ? 'artha-st' : undefined}
              pathLength={1}
              d="M 640 50 L 656 34 L 704 34"
              fill="none"
              stroke="var(--ad-blue)"
              strokeOpacity="0.75"
              strokeWidth="0.85"
              style={{ ['--ad-delay' as string]: '220ms' }}
            />
            <text x="658" y="30" fill="var(--ad-blue)" fontSize="8.5" fontFamily="var(--font-mono)">
              200-DMA
            </text>

            {/* Terminal focus nodes */}
            <circle cx="936" cy="22" r="3.5" fill="var(--ad-blue)" />
            <circle cx="936" cy="20" r="2.4" fill="var(--ad-ink)" />

            {/* Y-axis scale labels */}
            <text x="4" y="109" fill="var(--ad-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
              ±0.0
            </text>
            <text x="4" y="67" fill="var(--ad-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
              +14%
            </text>
            <text x="4" y="27" fill="var(--ad-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
              +28%
            </text>

            {/* X-axis horizon annotations */}
            <text x="48" y="122" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-mono)">
              T0
            </text>
            <text x="224" y="122" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-mono)" textAnchor="middle">
              1Y
            </text>
            <text x="402" y="122" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-mono)" textAnchor="middle">
              3Y
            </text>
            <text x="580" y="122" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-mono)" textAnchor="middle">
              5Y
            </text>
            <text x="758" y="122" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-mono)" textAnchor="middle">
              10Y
            </text>
            <text x="934" y="122" fill="var(--ad-blue)" fontSize="9" fontFamily="var(--font-mono)" textAnchor="end">
              20Y HORIZON
            </text>
          </svg>
        </div>

        {/* Footer Columns */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pb-6 border-b border-[var(--ad-rule)]/70">
          <div className="md:col-span-5 flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5">
              <BrandMark size={24} />
              <span className="font-medium text-base tracking-tight text-[var(--ad-ink)]">
                ArthaDvisor
              </span>
              <span className="artha-pill text-[10px]">v2.0</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ad-graphite)] max-w-md">
              Deterministic Indian Mutual Fund &amp; SIF research workbench. Browser-local CAMS/KFintech
              CAS decryption inside AES-GCM ephemeral sessionStorage — zero logins, zero tracking.
            </p>
          </div>

          <div className="md:col-span-4 flex flex-col gap-2">
            <p className="artha-eyebrow text-[10px]">WORKBENCH</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <Link href="/tools" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                All 72 Tools
              </Link>
              <Link href="/calculators" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                Calculators
              </Link>
              <Link href="/quant-lab" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                Quant Lab
              </Link>
              <Link href="/research/nav" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                NAV &amp; SIF Desk
              </Link>
              <Link href="/portfolio-xray" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                Portfolio X-Ray
              </Link>
              <Link href="/swp-simulator" className="text-[var(--ad-graphite)] hover:text-[var(--ad-blue)] transition-colors">
                SWP Simulator
              </Link>
            </div>
          </div>

          <div className="md:col-span-3 flex flex-col gap-2">
            <p className="artha-eyebrow text-[10px]">DATA &amp; CRYPTO</p>
            <ul className="flex flex-col gap-1 artha-mono text-[11px] text-[var(--ad-muted)]">
              <li>AMFI NAVAll &amp; SIF_NAVAll</li>
              <li>MFAPI.in Historical NAVs</li>
              <li>SEBI Monthly Disclosures</li>
              <li>Web Crypto AES-GCM · FIFO Tax</li>
            </ul>
          </div>
        </div>

        {/* Bottom Legal + Back to Top */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <p className="artha-mono text-[11px] text-[var(--ad-muted)]">
            MIT LICENSED · DETERMINISTIC TYPESCRIPT MATH · EDUCATIONAL USE ONLY, NOT SEBI INVESTMENT ADVICE
          </p>
          <button
            type="button"
            onClick={scrollToTop}
            aria-label="Back to top"
            className="artha-btn-outline text-xs shrink-0"
          >
            <Reicon icon={ArrowUp} size={14} />
            <span>Back to Top</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
