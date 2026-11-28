'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

export interface BlueprintSelectOption {
  value: string;
  label: string;
  hint?: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: BlueprintSelectOption[];
  placeholder?: string;
  searchable?: boolean;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

export function BlueprintSelect({
  value,
  onChange,
  options,
  placeholder = 'Select option…',
  searchable,
  ariaLabel,
  className,
  disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();

  const shouldShowSearch = searchable ?? options.length >= 10;

  const selected = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value],
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(query) ||
        (o.hint && o.hint.toLowerCase().includes(query)),
    );
  }, [options, q]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQ('');
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (!open) return;
    if (shouldShowSearch) {
      setTimeout(() => searchRef.current?.focus(), 15);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        setQ('');
        setTimeout(() => triggerRef.current?.focus(), 0);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, shouldShowSearch]);

  function commit(opt: BlueprintSelectOption) {
    onChange(opt.value);
    setOpen(false);
    setQ('');
    setTimeout(() => triggerRef.current?.focus(), 0);
  }

  return (
    <div ref={containerRef} className={`relative ${className ?? ''}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-label={ariaLabel}
        onClick={() => {
          setOpen((v) => !v);
          const idx = Math.max(
            0,
            options.findIndex((o) => o.value === value),
          );
          setActiveIdx(idx);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            if (!open) {
              e.preventDefault();
              setOpen(true);
            }
          }
        }}
        className={`w-full min-h-[44px] flex items-center justify-between gap-2 px-3.5 py-2 rounded-[var(--ad-r-btn)] border text-left text-sm transition-colors ${
          open
            ? 'border-[var(--ad-blue)] bg-[var(--ad-sheet)]'
            : 'border-[var(--ad-rule)] bg-[var(--ad-paper)] hover:border-[var(--ad-blue)]'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          className={`truncate ${
            selected ? 'text-[var(--ad-ink)]' : 'text-[var(--ad-muted)]'
          }`}
        >
          {selected ? selected.label : placeholder}
        </span>
        <Reicon
          icon={ChevronDown}
          size={16}
          className={`shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--ad-blue)]' : 'text-[var(--ad-muted)]'
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[var(--ad-sheet)] border border-[var(--ad-rule)] rounded-lg shadow-2xl overflow-hidden min-w-[200px]"
        >
          {shouldShowSearch && (
            <div className="group flex items-center gap-2 px-3 py-2 border-b border-[var(--ad-rule)] focus-within:border-b-[var(--ad-blue)] bg-[var(--ad-paper)]/70">
              <Reicon
                icon={Search}
                size={14}
                className="text-[var(--ad-muted)] group-focus-within:text-[var(--ad-blue)] shrink-0"
              />
              <input
                ref={searchRef}
                type="text"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveIdx((i) =>
                      filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
                    );
                  } else if (e.key === 'Enter' && filtered[activeIdx]) {
                    e.preventDefault();
                    commit(filtered[activeIdx]);
                  }
                }}
                placeholder="Filter options…"
                className="flex-1 bg-transparent border-0 text-xs text-[var(--ad-ink)] placeholder:text-[var(--ad-muted)] outline-none focus:outline-none focus-visible:outline-none min-h-[28px]"
              />
            </div>
          )}

          <div className="max-h-64 overflow-y-auto p-1">
            {filtered.length === 0 ? (
              <p className="text-xs text-[var(--ad-muted)] py-4 text-center">No matches found</p>
            ) : (
              filtered.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === activeIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => commit(opt)}
                    className={`w-full text-left flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-md text-xs transition-colors outline-none focus:outline-none ${
                      isSelected
                        ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] font-medium'
                        : isHighlighted
                          ? 'bg-[var(--ad-tile)] text-[var(--ad-ink)]'
                          : 'text-[var(--ad-graphite)] hover:bg-[var(--ad-tile)] hover:text-[var(--ad-ink)]'
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      {opt.hint && (
                        <span className="artha-mono text-[10px] text-[var(--ad-muted)]">
                          {opt.hint}
                        </span>
                      )}
                      {isSelected && (
                        <Reicon icon={Check} size={14} className="text-[var(--ad-blue)]" />
                      )}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
