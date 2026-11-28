'use client';

import { useMemo, useState } from 'react';

export type SortDirection = 'asc' | 'desc';

export interface SortColumnDef<T> {
  key: string;
  getValue: (row: T) => string | number | null | undefined;
}

export interface SortState {
  key: string;
  dir: SortDirection;
}

export function useSortableTable<T>(
  rows: readonly T[],
  columns: ReadonlyArray<SortColumnDef<T>>,
  initialSort: SortState | null = null,
) {
  const [sort, setSort] = useState<SortState | null>(initialSort);

  function toggleSort(key: string) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'desc' };
      if (prev.dir === 'desc') return { key, dir: 'asc' };
      return null;
    });
  }

  const sortedRows = useMemo(() => {
    if (!sort) return [...rows];
    const col = columns.find((c) => c.key === sort.key);
    if (!col) return [...rows];

    const copy = [...rows];
    copy.sort((a, b) => {
      const av = col.getValue(a);
      const bv = col.getValue(b);

      const aNull =
        av === null ||
        av === undefined ||
        av === '' ||
        (typeof av === 'number' && !Number.isFinite(av));
      const bNull =
        bv === null ||
        bv === undefined ||
        bv === '' ||
        (typeof bv === 'number' && !Number.isFinite(bv));
      if (aNull && bNull) return 0;
      if (aNull) return 1;
      if (bNull) return -1;

      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av).localeCompare(String(bv), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      }
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return copy;
  }, [rows, columns, sort]);

  return { sortedRows, sort, toggleSort, setSort };
}
