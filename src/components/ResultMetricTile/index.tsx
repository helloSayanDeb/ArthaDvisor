'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * Brief subtle highlight trigger when a computed KPI string updates (Item #32).
 * Respects `prefers-reduced-motion: reduce` via CSS (`animation-duration: 0.01ms`).
 */
export function useValueFlash(valueKey: string | number): boolean {
  const prevRef = useRef<string | number>(valueKey);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    if (prevRef.current === valueKey) return;
    prevRef.current = valueKey;
    const raf = requestAnimationFrame(() => setFlashing(true));
    const timer = setTimeout(() => setFlashing(false), 550);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [valueKey]);

  return flashing;
}

export function ResultFlashWrap({
  watchValue,
  className = '',
  children,
}: {
  watchValue: string | number;
  className?: string;
  children: React.ReactNode;
}) {
  const flashing = useValueFlash(watchValue);
  return (
    <div className={`${className} rounded-md transition-shadow ${flashing ? 'artha-value-flash' : ''}`}>
      {children}
    </div>
  );
}
