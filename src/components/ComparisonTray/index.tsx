'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Scale, Trash, Xmark } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { useComparisonTray } from '@/lib/comparisonContext';

export function ComparisonTray() {
  const { items, isOpen, setIsOpen, removeItem, clearAll } = useComparisonTray();
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTimeout(() => closeBtnRef.current?.focus(), 10);
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, setIsOpen]);

  const metricLabels = useMemo(() => {
    const labels: string[] = [];
    for (const item of items) {
      for (const m of item.metrics) {
        if (!labels.includes(m.label)) {
          labels.push(m.label);
        }
      }
    }
    return labels;
  }, [items]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Quant Comparison Tray"
      className="artha-no-print fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsOpen(false);
      }}
    >
      <div className="w-full max-w-2xl h-full bg-[var(--ad-sheet)] border-l border-[var(--ad-rule)] shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-[var(--ad-rule)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Reicon icon={Scale} size={18} className="text-[var(--ad-blue)]" />
            <div>
              <p className="artha-eyebrow text-[10px]">SIDE-BY-SIDE SCRATCHPAD</p>
              <h2 className="font-medium text-base text-[var(--ad-ink)]">
                Fund Comparison Tray ({items.length})
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                type="button"
                onClick={clearAll}
                className="artha-btn-outline text-xs text-[var(--ad-critical)] border-[var(--ad-critical)]/30"
              >
                <Reicon icon={Trash} size={14} />
                Clear All
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => setIsOpen(false)}
              className="artha-circ"
              aria-label="Close comparison tray"
            >
              <Reicon icon={Xmark} size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="artha-tile text-center py-12">
              <p className="artha-eyebrow mb-2">TRAY IS EMPTY</p>
              <p className="text-sm text-[var(--ad-graphite)] max-w-md mx-auto">
                Run a Historical Backtest, Rolling Returns analysis, or Risk Metrics study and click{' '}
                <strong>Pin to Compare</strong> to inspect funds side by side across tools.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Matrix Comparison Table */}
              <div className="overflow-x-auto border border-[var(--ad-rule)] rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)] bg-[var(--ad-tile)]">
                      <th className="text-left py-2.5 px-3 artha-eyebrow">Metric</th>
                      {items.map((item) => (
                        <th key={item.id} className="text-left py-2.5 px-3 min-w-[170px] align-top">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="artha-pill text-[9px] mb-1">{item.subtitle}</span>
                              <p className="font-medium text-xs text-[var(--ad-ink)] line-clamp-2">
                                {item.title}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeItem(item.id)}
                              className="artha-circ shrink-0 text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
                              aria-label={`Remove ${item.title} from comparison`}
                            >
                              <Reicon icon={Xmark} size={13} />
                            </button>
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {metricLabels.map((label) => (
                      <tr key={label} className="border-b border-[var(--ad-rule)]/50 last:border-0">
                        <td className="py-2 px-3 artha-mono text-[11px] text-[var(--ad-muted)] whitespace-nowrap">
                          {label}
                        </td>
                        {items.map((item) => {
                          const match = item.metrics.find((m) => m.label === label);
                          return (
                            <td key={item.id} className="py-2 px-3 artha-num font-semibold text-[var(--ad-ink)]">
                              {match ? match.value : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
