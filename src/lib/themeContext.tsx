'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type AdTheme = 'dark' | 'light';

interface ThemeContextValue {
  theme: AdTheme;
  toggleTheme: () => void;
  setTheme: (next: AdTheme) => void;
}

const THEME_STORAGE_KEY = 'ad_theme';

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  toggleTheme: () => undefined,
  setTheme: () => undefined,
});

function applyDomTheme(theme: AdTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.remove('dark', 'light');
  root.classList.add(theme);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AdTheme>('dark');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      const initial: AdTheme = saved === 'light' ? 'light' : 'dark';
      applyDomTheme(initial);
      Promise.resolve().then(() => setThemeState(initial));
    } catch {
      applyDomTheme('dark');
    }
  }, []);

  const setTheme = useCallback((next: AdTheme) => {
    setThemeState(next);
    applyDomTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: AdTheme = prev === 'dark' ? 'light' : 'dark';
      applyDomTheme(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
