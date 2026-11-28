'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { InfoCircle } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

interface MetricTooltipProps {
  term: string;
  description: string;
}

export function MetricTooltip({ term, description }: MetricTooltipProps) {
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [shiftX, setShiftX] = useState(0);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const pointerDownRef = useRef(false);
  const tooltipId = useId();

  const open = pinnedOpen || hoverOpen || focusOpen;

  function updateShiftX() {
    if (typeof window === 'undefined' || !wrapRef.current) {
      setShiftX(0);
      return;
    }
    const rect = wrapRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const margin = 12;
    const tipWidth = Math.min(240, window.innerWidth - margin * 2);
    let delta = 0;
    if (centerX + tipWidth / 2 > window.innerWidth - margin) {
      delta = window.innerWidth - margin - (centerX + tipWidth / 2);
    }
    if (centerX - tipWidth / 2 + delta < margin) {
      delta = margin - (centerX - tipWidth / 2);
    }
    setShiftX(Math.round(delta));
  }

  useEffect(() => {
    if (!open) return;
    function onDocDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setPinnedOpen(false);
        setHoverOpen(false);
        setFocusOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setPinnedOpen(false);
        setHoverOpen(false);
        setFocusOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center align-middle"
      onMouseEnter={() => {
        updateShiftX();
        setHoverOpen(true);
      }}
      onMouseLeave={() => setHoverOpen(false)}
    >
      <button
        type="button"
        aria-label={`About ${term}`}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onPointerDown={() => {
          pointerDownRef.current = true;
        }}
        onClick={() => {
          pointerDownRef.current = false;
          updateShiftX();
          setPinnedOpen((p) => !p);
        }}
        onFocus={() => {
          if (pointerDownRef.current) return;
          updateShiftX();
          setFocusOpen(true);
        }}
        onBlur={() => {
          pointerDownRef.current = false;
          setFocusOpen(false);
        }}
        className="artha-no-print inline-flex items-center justify-center min-h-[44px] min-w-[44px] -my-3 -mx-2 text-[var(--ad-muted)] hover:text-[var(--ad-blue)] focus-visible:text-[var(--ad-blue)] transition-colors cursor-pointer"
      >
        <Reicon icon={InfoCircle} size={13} />
      </button>

      {open && (
        <span
          id={tooltipId}
          role="tooltip"
          style={{ transform: `translateX(calc(-50% + ${shiftX}px))` }}
          className="artha-no-print absolute left-1/2 bottom-full mb-1.5 z-40 w-60 max-w-[calc(100vw-24px)] rounded-lg border border-[var(--ad-blue-border)] bg-[var(--ad-sheet)] px-3 py-2 text-[11px] leading-snug text-[var(--ad-ink)] shadow-xl pointer-events-none normal-case tracking-normal font-normal"
        >
          <strong className="block text-[var(--ad-blue)] artha-mono text-[10px] uppercase mb-0.5">
            {term}
          </strong>
          {description}
        </span>
      )}
    </span>
  );
}
