'use client';

import { memo, useCallback, useMemo, useState, type PointerEvent, type TouchEvent } from 'react';
import Link from 'next/link';
import { ArrowRightUp, Command } from 'reicon-react';
import { CommandSwitcher } from '@/components/CommandSwitcher';
import { Reicon } from '@/components/icons/Reicon';

export function BlueprintHeroActions() {
  const [cmdOpen, setCmdOpen] = useState(false);

  return (
    <>
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3">
        <Link href="/tools" className="artha-btn justify-center">
          <span>All 72 Tools &amp; SIF</span>
          <Reicon icon={ArrowRightUp} size={16} />
        </Link>
        <Link href="/portfolio-xray" className="artha-btn-outline justify-center">
          <span>Portfolio X-Ray</span>
        </Link>
        <Link href="/swp-simulator" className="artha-btn-outline justify-center">
          <span>SWP Tax Simulator</span>
        </Link>
        <button
          id="cmd-trigger"
          type="button"
          onClick={() => setCmdOpen(true)}
          className="artha-chip artha-no-print justify-center"
        >
          <Reicon icon={Command} size={15} />
          <span>Ctrl+K / ⌘K</span>
        </button>
      </div>
      <CommandSwitcher open={cmdOpen} onOpenChange={setCmdOpen} />
    </>
  );
}

const StaticBlueprintBackdrop = memo(function StaticBlueprintBackdrop() {
  return (
    <>
      {/* Ground datum & vertical elevation axes */}
      <path
        className="artha-st"
        pathLength={1}
        d="M 40 185 L 445 185"
        stroke="var(--ad-ink-drawing)"
        strokeWidth="1.5"
        style={{ ['--ad-delay' as string]: '0ms' }}
      />
      <path
        className="artha-st"
        pathLength={1}
        d="M 40 24 L 40 185"
        stroke="var(--ad-ink-drawing)"
        strokeWidth="1.05"
        style={{ ['--ad-delay' as string]: '80ms' }}
      />
      <path
        className="artha-st"
        pathLength={1}
        d="M 140 35 L 140 185 M 240 35 L 240 185 M 340 35 L 340 185 M 440 35 L 440 185"
        stroke="var(--ad-rule)"
        strokeWidth="0.75"
        strokeDasharray="3 3"
        style={{ ['--ad-delay' as string]: '140ms' }}
      />

      {/* Shaded section under equity compounding curve */}
      <path
        d="M 40 185 L 40 165 C 140 156, 250 124, 440 36 L 440 185 Z"
        fill="url(#artha-hatch-45)"
      />

      {/* Principal / Debt buffer line */}
      <path
        className="artha-st"
        pathLength={1}
        d="M 40 165 L 140 150 L 240 135 L 340 118 L 440 102"
        stroke="var(--ad-pencil)"
        strokeWidth="1.05"
        strokeDasharray="5 3"
        style={{ ['--ad-delay' as string]: '220ms' }}
      />

      {/* Primary Wealth Elevation Path */}
      <path
        className="artha-st"
        pathLength={1}
        d="M 40 165 C 140 156, 250 124, 440 36"
        stroke="var(--ad-ink)"
        strokeWidth="1.75"
        style={{ ['--ad-delay' as string]: '300ms' }}
      />

      {/* Dimension callout & level mark */}
      <path
        className="artha-st"
        pathLength={1}
        d="M 380 36 L 456 36 M 448 36 L 448 185"
        stroke="var(--ad-blue)"
        strokeWidth="0.8"
        style={{ ['--ad-delay' as string]: '420ms' }}
      />
      <text
        x="452"
        y="116"
        fill="var(--ad-blue)"
        fontSize="9"
        fontFamily="var(--font-ibm-plex-mono)"
        transform="rotate(-90 452 116)"
      >
        LTCG ₹1.25L EXEMPT
      </text>
      <text x="42" y="199" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-ibm-plex-mono)">
        ±0.00 START
      </text>
      <text x="396" y="199" fill="var(--ad-muted)" fontSize="9" fontFamily="var(--font-ibm-plex-mono)">
        +20Y HORIZON
      </text>
    </>
  );
});

export function BlueprintHeroCanvas() {
  const [lens, setLens] = useState<{ x: number; y: number; active: boolean }>({
    x: 240,
    y: 95,
    active: false,
  });

  const updateLensFromClient = useCallback(
    (svg: SVGSVGElement, clientX: number, clientY: number) => {
      const rect = svg.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const x = ((clientX - rect.left) / rect.width) * 480;
      const y = ((clientY - rect.top) / rect.height) * 220;
      setLens({
        x: Math.max(60, Math.min(420, x)),
        y: Math.max(45, Math.min(175, y)),
        active: true,
      });
    },
    [],
  );

  function handlePointerMove(e: PointerEvent<SVGSVGElement>) {
    updateLensFromClient(e.currentTarget, e.clientX, e.clientY);
  }

  function handleTouchMove(e: TouchEvent<SVGSVGElement>) {
    const touch = e.touches[0];
    if (!touch) return;
    updateLensFromClient(e.currentTarget, touch.clientX, touch.clientY);
  }

  const telemetry = useMemo(() => {
    const horizonYear = Math.max(1, Math.min(20, Math.round(((lens.x - 40) / 400) * 20)));
    const corpusLakhs = (12 * Math.pow(1.135, horizonYear)).toFixed(1);
    const lensLeft = Math.round(lens.x - 58);
    const lensTop = Math.round(lens.y - 38);
    return { horizonYear, corpusLakhs, lensLeft, lensTop };
  }, [lens.x, lens.y]);

  const lensGridPath = useMemo(
    () =>
      `M ${telemetry.lensLeft} ${telemetry.lensTop + 20} h 116 M ${telemetry.lensLeft} ${telemetry.lensTop + 40} h 116 M ${telemetry.lensLeft} ${telemetry.lensTop + 60} h 116 M ${telemetry.lensLeft + 30} ${telemetry.lensTop} v 76 M ${telemetry.lensLeft + 60} ${telemetry.lensTop} v 76 M ${telemetry.lensLeft + 90} ${telemetry.lensTop} v 76`,
    [telemetry.lensLeft, telemetry.lensTop],
  );

  return (
    <div className="artha-sheet relative overflow-hidden">
      <div className="flex items-center justify-between mb-3 gap-2">
        <span className="artha-eyebrow">(FIG. 01) // COMPOUNDING &amp; SWP ELEVATION</span>
        <span className="artha-mono text-[11px] text-[var(--ad-blue)]">
          SCALE 1:20Y · T+{telemetry.horizonYear}Y → ₹{telemetry.corpusLakhs}L
        </span>
      </div>

      <svg
        viewBox="0 0 480 220"
        role="img"
        aria-label="Interactive architectural blueprint compounding curve with pointer lens"
        className="w-full h-auto block select-none touch-none cursor-crosshair"
        onPointerDown={handlePointerMove}
        onPointerMove={handlePointerMove}
        onTouchStart={handleTouchMove}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => setLens((prev) => ({ ...prev, active: false }))}
        onPointerLeave={() => setLens((prev) => ({ ...prev, active: false }))}
      >
        <defs>
          <pattern id="artha-hatch-45" width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="8" stroke="var(--ad-blue)" strokeOpacity="0.28" strokeWidth="1" />
          </pattern>
          <clipPath id="artha-lens-clip">
            <rect x={telemetry.lensLeft} y={telemetry.lensTop} width="116" height="76" rx="4" />
          </clipPath>
        </defs>

        <StaticBlueprintBackdrop />

        {/* Blueprint Lens Overlay */}
        <g clipPath="url(#artha-lens-clip)">
          <rect x={telemetry.lensLeft} y={telemetry.lensTop} width="116" height="76" fill="#4353FF" />
          <path
            d={lensGridPath}
            stroke="#FFFFFF"
            strokeOpacity="0.22"
            strokeWidth="0.6"
          />
          <path
            d="M 40 165 L 140 150 L 240 135 L 340 118 L 440 102"
            stroke="#FFFFFF"
            strokeOpacity="0.65"
            strokeWidth="1"
            strokeDasharray="4 3"
            fill="none"
          />
          <path
            d="M 40 165 C 140 156, 250 124, 440 36"
            stroke="#FFFFFF"
            strokeWidth="2"
            fill="none"
          />
          <text
            x={telemetry.lensLeft + 8}
            y={telemetry.lensTop + 15}
            fill="#FFFFFF"
            fontSize="8.5"
            fontFamily="var(--font-ibm-plex-mono)"
          >
            Y{telemetry.horizonYear} · ₹{telemetry.corpusLakhs}L
          </text>
        </g>

        <rect
          x={telemetry.lensLeft}
          y={telemetry.lensTop}
          width="116"
          height="76"
          rx="4"
          fill="none"
          stroke={lens.active ? 'var(--ad-ink)' : 'var(--ad-blue)'}
          strokeWidth="1.2"
        />
      </svg>
    </div>
  );
}
