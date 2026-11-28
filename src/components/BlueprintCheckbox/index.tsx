'use client';

import React from 'react';

export interface BlueprintCheckboxProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
  className?: string;
}

export function BlueprintCheckbox({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
  className = '',
}: BlueprintCheckboxProps) {
  return (
    <label
      htmlFor={id}
      className={`group inline-flex items-center gap-3 min-h-[44px] py-1.5 select-none ${
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
      } ${className}`}
    >
      <span className="relative flex items-center justify-center w-5 h-5 shrink-0">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className={`w-5 h-5 rounded-[3px] border transition-colors flex items-center justify-center ${
            checked
              ? 'bg-[var(--ad-blue-fill)] border-[var(--ad-blue-fill)] text-white'
              : 'bg-[var(--ad-sheet)] border-[var(--ad-rule)] group-hover:border-[var(--ad-blue)]'
          } peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--ad-blue)]`}
        >
          {checked && (
            <svg
              viewBox="0 0 16 16"
              fill="none"
              className="w-3.5 h-3.5 stroke-current"
              strokeWidth={2.2}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <polyline points="3.2 8.5 6.5 11.8 12.8 4.5" />
            </svg>
          )}
        </span>
      </span>
      <span className="flex flex-col">
        <span className="text-sm text-[var(--ad-ink)] leading-snug">{label}</span>
        {description && (
          <span className="text-xs text-[var(--ad-muted)] leading-snug mt-0.5">{description}</span>
        )}
      </span>
    </label>
  );
}
