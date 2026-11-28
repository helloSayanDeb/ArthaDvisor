'use client';

import { Moon, Sun } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import { useTheme } from '@/lib/themeContext';

export function ThemeToggleButton({ className = '' }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const nextLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className={`artha-circ artha-no-print ${className}`}
      aria-label={nextLabel}
      title={nextLabel}
    >
      <Reicon icon={theme === 'dark' ? Sun : Moon} size={17} />
    </button>
  );
}
