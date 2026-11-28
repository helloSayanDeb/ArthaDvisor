'use client';

import { useEffect } from 'react';
import Link from 'next/link';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[ArthaDvisor]', error);
  }, [error]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[var(--ad-paper)] artha-dots px-5 text-center">
      <div className="max-w-sm flex flex-col items-center gap-5">
        <div className="rounded-xl border border-[var(--ad-critical)]/40 bg-[var(--ad-critical-soft)] px-6 py-4 w-full">
          <p className="artha-eyebrow text-[10px] mb-1 text-[var(--ad-critical)]">(ERR) // RUNTIME ERROR</p>
          <svg
            viewBox="0 0 320 60"
            aria-hidden="true"
            className="w-full h-auto block"
          >
            <path
              d="M 20 30 L 60 10 L 100 50 L 140 5 L 180 55 L 220 15 L 260 45 L 300 20"
              fill="none"
              stroke="var(--ad-critical)"
              strokeWidth="1.2"
              strokeOpacity="0.5"
              strokeDasharray="3 4"
            />
          </svg>
        </div>

        <div>
          <h1 className="artha-display text-3xl mb-2">Something went wrong</h1>
          <p className="text-sm text-[var(--ad-graphite)] leading-relaxed">
            An unexpected error occurred in this workbench sheet.
            {error.digest && (
              <span className="artha-mono text-[11px] block mt-1 text-[var(--ad-muted)]">
                Digest: {error.digest}
              </span>
            )}
          </p>
        </div>

        <div className="flex gap-3 flex-wrap justify-center">
          <button type="button" onClick={reset} className="artha-btn text-sm">
            Try Again
          </button>
          <Link href="/" className="artha-btn-outline text-sm">
            ← Workbench Hub
          </Link>
        </div>
      </div>
    </div>
  );
}
