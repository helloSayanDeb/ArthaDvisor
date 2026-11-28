'use client';

import { Sort, SortAsc, SortDesc } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import type { SortState } from '@/hooks/useSortableTable';

interface SortableThProps {
  label: string;
  columnKey: string;
  sort: SortState | null;
  onSort: (key: string) => void;
  align?: 'left' | 'right';
  className?: string;
}

export function SortableTh({
  label,
  columnKey,
  sort,
  onSort,
  align = 'left',
  className = '',
}: SortableThProps) {
  const isActive = sort?.key === columnKey;
  const ariaSort = isActive
    ? sort.dir === 'asc'
      ? 'ascending'
      : 'descending'
    : 'none';

  const Icon = !isActive ? Sort : sort.dir === 'asc' ? SortAsc : SortDesc;

  return (
    <th
      aria-sort={ariaSort}
      className={`${align === 'right' ? 'text-right' : 'text-left'} py-1 ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        className={`inline-flex items-center gap-1 min-h-[44px] px-1 -mx-1 rounded artha-eyebrow cursor-pointer transition-colors hover:text-[var(--ad-ink)] ${
          align === 'right' ? 'flex-row-reverse ml-auto' : ''
        } ${isActive ? 'text-[var(--ad-blue)]' : ''}`}
      >
        <span>{label}</span>
        <Reicon icon={Icon} size={12} className="shrink-0 opacity-80" />
      </button>
    </th>
  );
}
