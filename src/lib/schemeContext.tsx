'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useSearchParams } from 'next/navigation';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import type { MfNavSeriesResponse, MfSchemeSummary } from '@/types/mf';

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
          if (window.location.search) {
            const sp = new URLSearchParams(window.location.search);
            if (sp.has('scheme') || sp.has('name')) {
              sp.delete('scheme');
              sp.delete('name');
              const qs = sp.toString();
              const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
              window.history.replaceState(null, '', nextUrl);
            }
          }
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

/**
 * Re-hydrates activeScheme from URL `?scheme=...&name=...` on page load/reload when
 * sessionStorage is empty or stale (Item #3), resolving name via `/api/mf/[code]` if omitted.
 */
export function SchemeUrlHydrator() {
  const searchParams = useSearchParams();
  const { setActiveScheme } = useSchemeContext();
  const lastUrlKeyRef = useRef<string | null>(null);
  const fetchedCodeRef = useRef<number | null>(null);

  useEffect(() => {
    const rawCode = searchParams.get('scheme');
    const rawName = searchParams.get('name');
    const urlKey = `${rawCode ?? ''}:${rawName ?? ''}`;

    if (!rawCode) {
      lastUrlKeyRef.current = urlKey;
      return;
    }

    if (lastUrlKeyRef.current === urlKey) return;
    lastUrlKeyRef.current = urlKey;

    const code = Number(rawCode);
    if (!Number.isSafeInteger(code) || code <= 0) return;

    const current = getClientSnapshot();
    if (
      current &&
      current.schemeCode === code &&
      (!rawName || current.schemeName === rawName)
    ) {
      return;
    }

    if (rawName) {
      const { planType, optionType } = classifySchemeName(rawName);
      setActiveScheme({
        schemeCode: code,
        schemeName: rawName,
        planType,
        optionType,
      });
      return;
    }

    if (current?.schemeCode === code || fetchedCodeRef.current === code) return;
    fetchedCodeRef.current = code;

    let cancelled = false;
    fetch(`/api/mf/${code}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: MfNavSeriesResponse | null) => {
        if (cancelled || !json?.meta?.scheme_name) return;
        const { planType, optionType } = classifySchemeName(json.meta.scheme_name);
        setActiveScheme({
          schemeCode: json.meta.scheme_code ?? code,
          schemeName: json.meta.scheme_name,
          planType,
          optionType,
          sifCode: json.meta.sif_code ?? null,
          segment: json.meta.segment,
        });
      })
      .catch(() => {
        // ignore lookup failures
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, setActiveScheme]);

  return null;
}
