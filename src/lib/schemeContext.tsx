'use client';

import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { MfSchemeSummary } from '@/types/mf';

interface SchemeContextValue {
  activeScheme: MfSchemeSummary | null;
  setActiveScheme: (scheme: MfSchemeSummary | null) => void;
  buildToolUrl: (href: string, schemeOverride?: MfSchemeSummary | null) => string;
}

const SchemeContext = createContext<SchemeContextValue>({
  activeScheme: null,
  setActiveScheme: () => undefined,
  buildToolUrl: (href) => href,
});

const STORAGE_KEY = 'ad_active_scheme';
const listeners = new Set<() => void>();
let cachedRaw: string | null = null;
let cachedParsed: MfSchemeSummary | null = null;

function getClientSnapshot(): MfSchemeSummary | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedParsed;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = null;
      return null;
    }
    const parsed = JSON.parse(raw) as MfSchemeSummary;
    cachedParsed =
      typeof parsed?.schemeCode === 'number' && parsed?.schemeName ? parsed : null;
    return cachedParsed;
  } catch {
    cachedRaw = null;
    cachedParsed = null;
    return null;
  }
}

function getServerSnapshot(): MfSchemeSummary | null {
  return null;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const handleStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEY) {
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

function notifyStoreListeners(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function SchemeContextProvider({ children }: { children: ReactNode }) {
  const activeScheme = useSyncExternalStore(
    subscribe,
    getClientSnapshot,
    getServerSnapshot,
  );

  const setActiveScheme = useCallback((scheme: MfSchemeSummary | null) => {
    if (typeof window !== 'undefined') {
      try {
        if (scheme) {
          const serialized = JSON.stringify(scheme);
          window.sessionStorage.setItem(STORAGE_KEY, serialized);
          cachedRaw = serialized;
          cachedParsed = scheme;
        } else {
          window.sessionStorage.removeItem(STORAGE_KEY);
          cachedRaw = null;
          cachedParsed = null;
        }
      } catch {
        // ignore storage restrictions
      }
      notifyStoreListeners();
    }
  }, []);

  const buildToolUrl = useCallback(
    (href: string, schemeOverride?: MfSchemeSummary | null) => {
      const target = schemeOverride !== undefined ? schemeOverride : activeScheme;
      if (!target) return href;
      const params = new URLSearchParams();
      params.set('scheme', String(target.schemeCode));
      params.set('name', target.schemeName);
      return `${href}?${params.toString()}`;
    },
    [activeScheme],
  );

  return (
    <SchemeContext.Provider value={{ activeScheme, setActiveScheme, buildToolUrl }}>
      {children}
    </SchemeContext.Provider>
  );
}

export function useSchemeContext() {
  return useContext(SchemeContext);
}
