'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export interface ComparisonMetric {
  label: string;
  value: string;
}

export interface ComparisonItem {
  id: string;
  source: 'backtest' | 'rolling' | 'risk';
  title: string;
  subtitle: string;
  schemeCode?: number;
  metrics: ComparisonMetric[];
  pinnedAt: string;
}

interface ComparisonContextValue {
  items: ComparisonItem[];
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  pinItem: (item: ComparisonItem) => void;
  removeItem: (id: string) => void;
  clearAll: () => void;
}

const STORAGE_KEY = 'ad_compare_tray';
const MAX_ITEMS = 6;

const ComparisonContext = createContext<ComparisonContextValue>({
  items: [],
  isOpen: false,
  setIsOpen: () => undefined,
  pinItem: () => undefined,
  removeItem: () => undefined,
  clearAll: () => undefined,
});

export function ComparisonProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ComparisonItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const valid = parsed.filter(
          (x): x is ComparisonItem =>
            Boolean(x && typeof x.id === 'string' && typeof x.title === 'string' && Array.isArray(x.metrics)),
        );
        if (valid.length > 0) {
          Promise.resolve().then(() => setItems(valid.slice(0, MAX_ITEMS)));
        }
      }
    } catch {
      // ignore invalid storage
    }
  }, []);

  const persist = useCallback((next: ComparisonItem[]) => {
    try {
      if (next.length === 0) {
        window.sessionStorage.removeItem(STORAGE_KEY);
      } else {
        window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const pinItem = useCallback(
    (item: ComparisonItem) => {
      setItems((prev) => {
        const filtered = prev.filter((x) => x.id !== item.id);
        const next = [item, ...filtered].slice(0, MAX_ITEMS);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const removeItem = useCallback(
    (id: string) => {
      setItems((prev) => {
        const next = prev.filter((x) => x.id !== id);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const clearAll = useCallback(() => {
    setItems([]);
    persist([]);
  }, [persist]);

  return (
    <ComparisonContext.Provider
      value={{ items, isOpen, setIsOpen, pinItem, removeItem, clearAll }}
    >
      {children}
    </ComparisonContext.Provider>
  );
}

export function useComparisonTray() {
  return useContext(ComparisonContext);
}
