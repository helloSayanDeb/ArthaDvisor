'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Xmark } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import type { MfSchemeSummary } from '@/types/mf';

interface Props {
  value: MfSchemeSummary | null;
  onChange: (scheme: MfSchemeSummary | null) => void;
  placeholder?: string;
  className?: string;
  showFilters?: boolean;
  inputId?: string;
}

type PlanFilter = 'all' | 'direct' | 'regular';
type OptionFilter = 'all' | 'growth' | 'idcw';

export function SchemeSearchCombobox({
  value,
  onChange,
  placeholder = 'Search Indian mutual funds (e.g. Parag Parikh, Nifty 50)…',
  className,
  showFilters = true,
  inputId,
}: Props) {
  const [q, setQ] = useState(value?.schemeName ?? '');
  const [isEditing, setIsEditing] = useState(false);
  const [debouncedQ, setDebouncedQ] = useState('');
  const [planFilter, setPlanFilter] = useState<PlanFilter>('all');
  const [optionFilter, setOptionFilter] = useState<OptionFilter>('all');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const inputText = isEditing ? q : (value?.schemeName ?? q);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(inputText.trim());
    }, 220);
    return () => clearTimeout(timer);
  }, [inputText]);

  const { data: results = [], isFetching, isError } = useQuery<MfSchemeSummary[]>({
    queryKey: ['mf-search', debouncedQ, planFilter, optionFilter],
    queryFn: async () => {
      if (debouncedQ.length < 2) return [];
      const params = new URLSearchParams({
        q: debouncedQ,
        plan: planFilter,
        option: optionFilter,
      });
      const res = await fetch(`/api/mf/search?${params.toString()}`);
      if (!res.ok) throw new Error(`Search failed (${res.status})`);
      const payload = (await res.json()) as { results?: MfSchemeSummary[] } | MfSchemeSummary[];
      return Array.isArray(payload) ? payload : (payload.results ?? []);
    },
    enabled: debouncedQ.length >= 2,
    staleTime: 5 * 60 * 1000,
  });

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  function handleSelect(scheme: MfSchemeSummary) {
    onChange(scheme);
    setQ(scheme.schemeName);
    setIsEditing(false);
    setOpen(false);
  }

  function handleClear() {
    onChange(null);
    setQ('');
    setIsEditing(false);
    setDebouncedQ('');
    setOpen(false);
  }

  return (
    <div ref={containerRef} className={`relative ${className ?? ''}`}>
      {showFilters && (
        <div className="flex flex-wrap gap-1.5 mb-2" role="group" aria-label="Scheme plan filters">
          {(['all', 'direct', 'regular'] as PlanFilter[]).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={planFilter === p}
              onClick={() => setPlanFilter(p)}
              className="artha-chip text-xs capitalize"
            >
              {p === 'all' ? 'All Plans' : p}
            </button>
          ))}
          {(['all', 'growth', 'idcw'] as OptionFilter[]).map((opt) => (
            <button
              key={opt}
              type="button"
              aria-pressed={optionFilter === opt}
              onClick={() => setOptionFilter(opt)}
              className="artha-chip text-xs uppercase"
            >
              {opt === 'all' ? 'All Opt' : opt}
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ad-muted)] pointer-events-none">
          <Reicon icon={Search} size={16} />
        </span>
        <input
          id={inputId}
          type="text"
          value={inputText}
          onChange={(e) => {
            setIsEditing(true);
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          placeholder={placeholder}
          aria-label={placeholder}
          className="artha-input pl-9 pr-11 w-full"
          autoComplete="off"
        />
        {(inputText || value) && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded text-[var(--ad-muted)] hover:text-[var(--ad-ink)]"
            aria-label="Clear scheme search"
          >
            <Reicon icon={Xmark} size={15} />
          </button>
        )}
      </div>

      {open && debouncedQ.length >= 2 && (
        <div className="absolute top-full left-0 right-0 mt-1 z-50 bg-[var(--ad-sheet)] border border-[var(--ad-rule)] rounded-lg shadow-xl overflow-hidden max-h-72 overflow-y-auto">
          {isFetching && (
            <p className="artha-mono text-xs text-[var(--ad-muted)] px-4 py-4">
              Searching AMFI catalog…
            </p>
          )}
          {isError && (
            <p className="text-xs text-[var(--ad-critical)] px-4 py-4">
              Could not reach MFAPI search. Please retry.
            </p>
          )}
          {!isFetching && !isError && results.length === 0 && (
            <p className="text-sm text-[var(--ad-muted)] px-4 py-6 text-center">
              No schemes found for &ldquo;{debouncedQ}&rdquo;
            </p>
          )}
          {results.slice(0, 60).map((s) => (
            <button
              key={s.schemeCode}
              type="button"
              onClick={() => handleSelect(s)}
              className="w-full text-left px-4 py-2.5 min-h-[44px] hover:bg-[var(--ad-blue-soft)] border-b border-[var(--ad-rule)] last:border-0 transition-colors"
            >
                <p className="text-sm font-medium text-[var(--ad-ink)] line-clamp-1">{s.schemeName}</p>
                <div className="flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="text-xs text-[var(--ad-muted)] artha-mono">
                    {s.sifCode ? s.sifCode : `#${s.schemeCode}`}
                  </span>
                  {s.segment === 'SIF' && (
                    <span className="text-[10px] artha-mono px-1.5 py-0.5 rounded bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] font-medium">
                      SIF
                    </span>
                  )}
                  <span
                    className={`text-[10px] artha-mono px-1.5 py-0.5 rounded ${
                      s.planType === 'Direct'
                        ? 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)]'
                        : 'bg-[var(--ad-tile)] text-[var(--ad-graphite)]'
                    }`}
                  >
                    {s.planType}
                  </span>
                  <span className="text-[10px] artha-mono px-1.5 py-0.5 rounded bg-[var(--ad-tile)] text-[var(--ad-graphite)]">
                    {s.optionType}
                  </span>
                  {s.amcName && (
                    <span className="text-[10px] artha-mono text-[var(--ad-muted)] truncate max-w-[180px]">
                      {s.amcName}
                    </span>
                  )}
                  {s.latestNav && (
                    <span className="text-[10px] artha-mono text-[var(--ad-graphite)] ml-auto">
                      ₹{s.latestNav.toFixed(2)}
                    </span>
                  )}
                </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
