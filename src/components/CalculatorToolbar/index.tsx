'use client';

import { useState } from 'react';
import { Check, Refresh, Share } from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';

interface CalculatorToolbarProps {
  onReset: () => void;
  buildShareUrl: () => string;
  shareSummary?: string;
  children?: React.ReactNode;
}

export function CalculatorToolbar({
  onReset,
  buildShareUrl,
  shareSummary,
  children,
}: CalculatorToolbarProps) {
  const [copied, setCopied] = useState<'link' | 'summary' | null>(null);

  async function copyText(text: string, kind: 'link' | 'summary') {
    let copiedOk = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        copiedOk = true;
      } catch {
        copiedOk = false;
      }
    }
    if (!copiedOk) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copiedOk = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copiedOk = false;
      }
    }
    if (copiedOk) {
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 artha-no-print">
      <button
        type="button"
        onClick={() => copyText(buildShareUrl(), 'link')}
        className="artha-btn-outline text-xs"
      >
        <Reicon icon={copied === 'link' ? Check : Share} size={14} />
        <span>{copied === 'link' ? 'Link Copied' : 'Share Link'}</span>
      </button>

      {shareSummary && (
        <button
          type="button"
          onClick={() => copyText(shareSummary, 'summary')}
          className="artha-btn-outline text-xs"
        >
          <Reicon icon={copied === 'summary' ? Check : Share} size={14} />
          <span>{copied === 'summary' ? 'Result Copied' : 'Copy Result'}</span>
        </button>
      )}

      <button
        type="button"
        onClick={onReset}
        className="artha-btn-outline text-xs"
        aria-label="Reset inputs to defaults"
      >
        <Reicon icon={Refresh} size={14} />
        <span>Reset</span>
      </button>

      {children}
    </div>
  );
}
