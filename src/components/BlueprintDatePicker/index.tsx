'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

interface Props {
  value: string; // YYYY-MM-DD
  onChange: (isoDate: string) => void;
  min?: string;
  max?: string;
  ariaLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
}

type PickerView = 'day' | 'month' | 'year';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function parseIso(iso: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function toIso(year: number, month: number, day: number): string {
  const mm = String(month + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

function formatDisplay(iso: string, compact?: boolean): string {
  const parsed = parseIso(iso);
  if (!parsed) return 'Select date';
  if (compact) return iso;
  return `${String(parsed.day).padStart(2, '0')} ${SHORT_MONTHS[parsed.month]} ${parsed.year}`;
}

export function BlueprintDatePicker({
  value,
  onChange,
  min,
  max,
  ariaLabel,
  className,
  compact,
  disabled,
}: Props) {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const parsedVal = useMemo(() => parseIso(value), [value]);
  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState<PickerView>('day');
  const [viewYear, setViewYear] = useState(() => parsedVal?.year ?? new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parsedVal?.month ?? new Date().getMonth());
  const [popoverOffsetX, setPopoverOffsetX] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setViewMode('day');
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        setViewMode('day');
        setTimeout(() => triggerRef.current?.focus(), 0);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function toggleOpen() {
    if (disabled) return;
    if (!open) {
      const p = parseIso(value);
      if (p) {
        setViewYear(p.year);
        setViewMonth(p.month);
      }
      setViewMode('day');
      if (typeof window !== 'undefined' && triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const popoverWidth = Math.min(280, window.innerWidth - 16);
        const clampedLeft = Math.max(
          8,
          Math.min(rect.left, window.innerWidth - popoverWidth - 8),
        );
        setPopoverOffsetX(Math.round(clampedLeft - rect.left));
      } else {
        setPopoverOffsetX(0);
      }
    }
    setOpen((o) => !o);
  }

  function prevStep() {
    if (viewMode === 'month') {
      setViewYear((y) => y - 1);
      return;
    }
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextStep() {
    if (viewMode === 'month') {
      setViewYear((y) => y + 1);
      return;
    }
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();
    const cells: Array<{
      iso: string;
      day: number;
      inMonth: boolean;
      disabled: boolean;
    }> = [];

    for (let i = firstDay - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      const iso = toIso(py, pm, d);
      cells.push({
        iso,
        day: d,
        inMonth: false,
        disabled: Boolean((min && iso < min) || (max && iso > max)),
      });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toIso(viewYear, viewMonth, d);
      cells.push({
        iso,
        day: d,
        inMonth: true,
        disabled: Boolean((min && iso < min) || (max && iso > max)),
      });
    }

    const trailing = (7 - (cells.length % 7)) % 7;
    const totalToFill = cells.length + trailing < 42 ? trailing + 7 : trailing;
    for (let d = 1; d <= totalToFill; d++) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      const iso = toIso(ny, nm, d);
      cells.push({
        iso,
        day: d,
        inMonth: false,
        disabled: Boolean((min && iso < min) || (max && iso > max)),
      });
    }

    return cells;
  }, [viewYear, viewMonth, min, max]);

  const yearChoices = useMemo(() => {
    const current = new Date().getFullYear();
    const minY = min ? Number(min.slice(0, 4)) : 1998;
    const maxY = max ? Number(max.slice(0, 4)) : current + 5;
    const list: number[] = [];
    for (let y = maxY; y >= minY; y--) list.push(y);
    return list;
  }, [min, max]);

  function selectDate(iso: string) {
    if ((min && iso < min) || (max && iso > max)) return;
    onChange(iso);
    setOpen(false);
    setViewMode('day');
    setTimeout(() => triggerRef.current?.focus(), 0);
  }

  return (
    <div ref={containerRef} className={`relative ${className ?? 'w-full'}`} data-blueprint-datepicker="true">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label={ariaLabel}
        onClick={toggleOpen}
        className={`artha-input flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
          compact ? 'min-h-[34px] py-1 px-2 text-xs' : 'text-xs sm:text-sm'
        }`}
      >
        <span className={`artha-mono truncate ${parsedVal ? 'text-[var(--ad-ink)]' : 'text-[var(--ad-muted)]'}`}>
          {formatDisplay(value, compact)}
        </span>
        <Reicon
          icon={Calendar}
          size={compact ? 13 : 15}
          className="text-[var(--ad-muted)] shrink-0"
        />
      </button>

      {open && (
        <div
          id={popoverId}
          role="dialog"
          aria-label={ariaLabel ? `${ariaLabel} calendar` : 'Date picker'}
          style={{ left: `${popoverOffsetX}px` }}
          className="absolute z-50 mt-1.5 w-[280px] max-w-[calc(100vw-16px)] rounded-xl border border-[var(--ad-rule)] bg-[var(--ad-sheet)] shadow-2xl p-3 select-none"
        >
          {/* Header: Month/Year Jump + Arrows */}
          <div className="flex items-center justify-between gap-1 pb-2.5 mb-2 border-b border-[var(--ad-rule)]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'month' ? 'day' : 'month'))}
                className={`px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  viewMode === 'month'
                    ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)]'
                    : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                }`}
              >
                {MONTHS[viewMonth]}
              </button>
              <button
                type="button"
                onClick={() => setViewMode((m) => (m === 'year' ? 'day' : 'year'))}
                aria-label="Jump to year"
                className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium artha-mono transition-colors cursor-pointer ${
                  viewMode === 'year'
                    ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)]'
                    : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                }`}
              >
                <span>{viewYear}</span>
                <Reicon
                  icon={ChevronDown}
                  size={13}
                  className={`text-[var(--ad-muted)] transition-transform ${viewMode === 'year' ? 'rotate-180' : ''}`}
                />
              </button>
            </div>

            {viewMode !== 'year' && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={prevStep}
                  aria-label={viewMode === 'month' ? 'Previous year' : 'Previous month'}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--ad-graphite)] hover:text-[var(--ad-ink)] hover:bg-[var(--ad-tile)] transition-colors cursor-pointer"
                >
                  <Reicon icon={ChevronLeft} size={15} />
                </button>
                <button
                  type="button"
                  onClick={nextStep}
                  aria-label={viewMode === 'month' ? 'Next year' : 'Next month'}
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--ad-graphite)] hover:text-[var(--ad-ink)] hover:bg-[var(--ad-tile)] transition-colors cursor-pointer"
                >
                  <Reicon icon={ChevronRight} size={15} />
                </button>
              </div>
            )}
          </div>

          {viewMode === 'year' && (
            <div className="max-h-52 overflow-y-auto grid grid-cols-4 gap-1 py-1">
              {yearChoices.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => {
                    setViewYear(yr);
                    setViewMode('month');
                  }}
                  className={`py-1.5 rounded-md text-xs artha-mono transition-colors cursor-pointer ${
                    yr === viewYear
                      ? 'bg-[var(--ad-blue-fill)] text-[var(--ad-on-accent)] font-semibold'
                      : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          )}

          {viewMode === 'month' && (
            <div className="grid grid-cols-3 gap-1.5 py-1">
              {SHORT_MONTHS.map((mLabel, mIdx) => (
                <button
                  key={mLabel}
                  type="button"
                  onClick={() => {
                    setViewMonth(mIdx);
                    setViewMode('day');
                  }}
                  className={`py-2 rounded-md text-xs artha-mono transition-colors cursor-pointer ${
                    mIdx === viewMonth
                      ? 'bg-[var(--ad-blue-fill)] text-[var(--ad-on-accent)] font-semibold'
                      : 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                  }`}
                >
                  {mLabel}
                </button>
              ))}
            </div>
          )}

          {viewMode === 'day' && (
            <>
              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-0.5 mb-1">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="text-center artha-mono text-[10px] uppercase text-[var(--ad-muted)] py-1"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Day Cells */}
              <div className="grid grid-cols-7 gap-0.5">
                {calendarCells.map((cell) => {
                  const isSelected = cell.iso === value;
                  const isToday = cell.iso === todayIso;
                  return (
                    <button
                      key={cell.iso}
                      type="button"
                      disabled={cell.disabled}
                      onClick={() => selectDate(cell.iso)}
                      className={`h-8 rounded-md text-xs artha-mono flex items-center justify-center transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                        isSelected
                          ? 'bg-[var(--ad-blue-fill)] text-[var(--ad-on-accent)] font-semibold'
                          : isToday
                            ? 'border border-[var(--ad-blue)] text-[var(--ad-blue)] hover:bg-[var(--ad-blue-soft)]'
                            : cell.inMonth
                              ? 'text-[var(--ad-ink)] hover:bg-[var(--ad-tile)]'
                              : 'text-[var(--ad-muted)]/50 hover:bg-[var(--ad-tile)]'
                      }`}
                    >
                      {cell.day}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* Footer: Today + Close */}
          <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-[var(--ad-rule)]">
            <button
              type="button"
              disabled={Boolean((min && todayIso < min) || (max && todayIso > max))}
              onClick={() => selectDate(todayIso)}
              className="artha-mono text-[11px] text-[var(--ad-blue)] hover:underline disabled:opacity-40 cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setViewMode('day');
              }}
              className="artha-mono text-[11px] text-[var(--ad-muted)] hover:text-[var(--ad-ink)] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
