'use client';

import { useCallback, useRef, useState, type KeyboardEvent } from 'react';

/**
 * Keyboard row navigation for data tables (ArrowUp, ArrowDown, Home, End, Enter).
 * Attach `tbodyProps` to `<tbody>` and `getRowProps(index)` to each `<tr>`.
 */
export function useTableKeyboardNav(
  rowCount: number,
  onActivate?: (index: number) => void,
) {
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);

  const safeActiveIndex = activeIndex >= 0 && activeIndex < rowCount ? activeIndex : -1;

  const focusRow = useCallback(
    (idx: number) => {
      if (rowCount <= 0) return;
      const clamped = Math.max(0, Math.min(rowCount - 1, idx));
      setActiveIndex(clamped);
      rowRefs.current[clamped]?.scrollIntoView({ block: 'nearest' });
    },
    [rowCount],
  );

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTableSectionElement>) => {
      if (rowCount <= 0) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusRow(safeActiveIndex < 0 ? 0 : safeActiveIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusRow(safeActiveIndex <= 0 ? 0 : safeActiveIndex - 1);
      } else if (e.key === 'Home') {
        e.preventDefault();
        focusRow(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        focusRow(rowCount - 1);
      } else if (e.key === 'Enter' && safeActiveIndex >= 0 && safeActiveIndex < rowCount) {
        // Ignore Enter if focus is already on an interactive button/link inside the row
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
        e.preventDefault();
        onActivate?.(safeActiveIndex);
      }
    },
    [rowCount, safeActiveIndex, focusRow, onActivate],
  );

  const tbodyProps = {
    tabIndex: rowCount > 0 ? 0 : undefined,
    onKeyDown,
    'aria-activedescendant': safeActiveIndex >= 0 ? `artha-row-${safeActiveIndex}` : undefined,
    className: 'focus-visible:outline-2 focus-visible:outline-[var(--ad-blue)]',
  };

  function getRowProps(index: number) {
    const isActive = index === safeActiveIndex;
    return {
      id: `artha-row-${index}`,
      ref: (el: HTMLTableRowElement | null) => {
        rowRefs.current[index] = el;
      },
      'aria-selected': isActive,
      onClick: () => setActiveIndex(index),
      className: `border-b border-[var(--ad-rule)]/50 transition-colors ${
        isActive ? 'bg-[var(--ad-blue-soft)]' : 'hover:bg-[var(--ad-tile)]/60'
      }`,
    };
  }

  return { tbodyProps, getRowProps, activeIndex: safeActiveIndex, setActiveIndex };
}
