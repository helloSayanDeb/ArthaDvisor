'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

type Primitive = number | string | boolean | undefined;

export interface UsePersistedFormOptions<T> {
  /** Optional custom query-string serializer (used for complex shapes like cashflow arrays) */
  serializeToQuery?: (state: T) => URLSearchParams;
  /** Optional custom query-string deserializer */
  deserializeFromQuery?: (params: URLSearchParams) => T | null;
  /** Optional validator/sanitizer for localStorage payloads */
  validateStored?: (raw: unknown) => T | null;
}

function defaultParseQuery<T extends Record<string, Primitive>>(
  params: URLSearchParams,
  defaults: T,
): Partial<T> | null {
  let foundAny = false;
  const patch: Partial<T> = {};
  for (const key of Object.keys(defaults) as Array<keyof T>) {
    const raw = params.get(String(key));
    if (raw === null) continue;
    const defVal = defaults[key];
    if (typeof defVal === 'number') {
      const n = Number(raw);
      if (Number.isFinite(n)) {
        patch[key] = n as T[keyof T];
        foundAny = true;
      }
    } else if (typeof defVal === 'boolean') {
      if (raw === '1' || raw === 'true') {
        patch[key] = true as T[keyof T];
        foundAny = true;
      } else if (raw === '0' || raw === 'false') {
        patch[key] = false as T[keyof T];
        foundAny = true;
      }
    } else if (typeof defVal === 'string') {
      patch[key] = raw as T[keyof T];
      foundAny = true;
    }
  }
  return foundAny ? patch : null;
}

function defaultSerializeQuery<T extends Record<string, Primitive>>(state: T): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [key, val] of Object.entries(state)) {
    if (val === undefined) continue;
    if (typeof val === 'boolean') {
      sp.set(key, val ? '1' : '0');
    } else {
      sp.set(key, String(val));
    }
  }
  return sp;
}

function defaultValidateStored<T extends Record<string, Primitive>>(
  raw: unknown,
  defaults: T,
): T | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const merged = { ...defaults };
  let validCount = 0;
  for (const key of Object.keys(defaults) as Array<keyof T>) {
    const candidate = obj[String(key)];
    if (candidate === undefined) continue;
    const defVal = defaults[key];
    if (typeof defVal === 'number' && typeof candidate === 'number' && Number.isFinite(candidate)) {
      merged[key] = candidate as T[keyof T];
      validCount++;
    } else if (typeof defVal === 'boolean' && typeof candidate === 'boolean') {
      merged[key] = candidate as T[keyof T];
      validCount++;
    } else if (typeof defVal === 'string' && typeof candidate === 'string') {
      merged[key] = candidate as T[keyof T];
      validCount++;
    }
  }
  return validCount > 0 ? merged : null;
}

/**
 * Persists calculator/tool form state to `localStorage` keyed by route and
 * supports shareable URL query parameter hydration without SSR hydration mismatches.
 */
export function usePersistedForm<T>(
  storageKey: string,
  defaults: T,
  options?: UsePersistedFormOptions<T>,
) {
  const [state, setState] = useState<T>(defaults);
  const [hydrated, setHydrated] = useState(false);
  const defaultsRef = useRef(defaults);
  const optionsRef = useRef(options);

  useEffect(() => {
    defaultsRef.current = defaults;
    optionsRef.current = options;
  }, [defaults, options]);

  useEffect(() => {
    let resolved: T | null = null;

    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.toString().length > 0) {
        if (optionsRef.current?.deserializeFromQuery) {
          resolved = optionsRef.current.deserializeFromQuery(sp);
        } else if (
          defaultsRef.current &&
          typeof defaultsRef.current === 'object' &&
          !Array.isArray(defaultsRef.current)
        ) {
          const patch = defaultParseQuery(
            sp,
            defaultsRef.current as Record<string, Primitive>,
          );
          if (patch) {
            resolved = { ...defaultsRef.current, ...patch } as T;
          }
        }
      }

      if (!resolved) {
        const raw = window.localStorage.getItem(storageKey);
        if (raw) {
          const parsed: unknown = JSON.parse(raw);
          if (optionsRef.current?.validateStored) {
            resolved = optionsRef.current.validateStored(parsed);
          } else if (
            defaultsRef.current &&
            typeof defaultsRef.current === 'object' &&
            !Array.isArray(defaultsRef.current)
          ) {
            resolved = defaultValidateStored(
              parsed,
              defaultsRef.current as Record<string, Primitive>,
            ) as T | null;
          }
        }
      }
    } catch {
      resolved = null;
    }

    Promise.resolve().then(() => {
      if (resolved) {
        setState(resolved);
      }
      setHydrated(true);
    });
  }, [storageKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [storageKey, state, hydrated]);

  const reset = useCallback(() => {
    setState(defaultsRef.current);
    try {
      window.localStorage.removeItem(storageKey);
      if (window.location.search) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      // ignore
    }
  }, [storageKey]);

  const buildShareUrl = useCallback(() => {
    const sp = optionsRef.current?.serializeToQuery
      ? optionsRef.current.serializeToQuery(state)
      : state && typeof state === 'object' && !Array.isArray(state)
        ? defaultSerializeQuery(state as Record<string, Primitive>)
        : new URLSearchParams();
    const qs = sp.toString();
    if (typeof window === 'undefined') return qs ? `?${qs}` : '';
    return `${window.location.origin}${window.location.pathname}${qs ? `?${qs}` : ''}`;
  }, [state]);

  return { state, setState, reset, buildShareUrl, hydrated };
}
