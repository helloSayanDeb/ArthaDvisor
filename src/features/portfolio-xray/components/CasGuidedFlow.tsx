'use client';

import { useState, type DragEvent } from 'react';
import {
  ArrowRightUp,
  CheckCircle,
  Eye,
  EyeOff,
  FilePdf,
  Key,
  Lock,
  ShieldCheck,
  Upload,
} from 'reicon-react';
import { Reicon } from '@/components/icons/Reicon';
import type { CasParseProgress } from '@/features/portfolio-xray/helpers/casParser';

type CasPortalId = 'mfcentral' | 'cams' | 'kfintech';

interface PortalGuideMeta {
  id: CasPortalId;
  label: string;
  badge: string;
  url: string;
  ctaLabel: string;
  statementPick: string;
  deliveryPick: string;
  passwordRule: string;
  passwordExample: string;
  usesPanDobHelper: boolean;
  steps: string[];
}

const PORTAL_GUIDES: Record<CasPortalId, PortalGuideMeta> = {
  mfcentral: {
    id: 'mfcentral',
    label: 'MFCentral',
    badge: 'Recommended',
    url: 'https://www.mfcentral.com/',
    ctaLabel: 'Open MFCentral Portal',
    statementPick: 'Statements → Consolidated Account Statement (CAS) → Detailed',
    deliveryPick: 'Choose Specific Period / Since Inception · Format: PDF',
    passwordRule: 'Either the custom password you set OR PAN (UPPERCASE) + DOB (DDMMYYYY).',
    passwordExample: 'ABCDE1234F15081995',
    usesPanDobHelper: true,
    steps: [
      'Sign in to MFCentral with PAN & mobile OTP.',
      'Go to Statements → CAS → select Detailed Statement (not Summary).',
      'Download the PDF file and drop it into Step 2 on the right.',
    ],
  },
  cams: {
    id: 'cams',
    label: 'CAMS Online',
    badge: 'Mailback PDF',
    url: 'https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement',
    ctaLabel: 'Open CAMS CAS Request',
    statementPick: 'Statement Type: Detailed · Folio Listing: With / Without Zero Balance',
    deliveryPick: 'Period: Specific Period / Current FY · Enter custom PDF Password',
    passwordRule: 'Uses the exact Mailback Password you enter while requesting on CAMS (case-sensitive).',
    passwordExample: 'YourCamsMailbackPass',
    usesPanDobHelper: false,
    steps: [
      'Open CAMS Mailback CAS and select Detailed Statement (includes CAMS + KFintech).',
      'Enter your registered email + set a memorable PDF password on their form.',
      'Download the CAS PDF from your inbox (5–10 mins) and drop it on the right.',
    ],
  },
  kfintech: {
    id: 'kfintech',
    label: 'KFintech',
    badge: 'eCAS PDF',
    url: 'https://mfs.kfintech.com/investor/General/ConsolidatedAccountStatement',
    ctaLabel: 'Open KFintech eCAS',
    statementPick: 'Statement Option: Detailed CAS · Format: PDF',
    deliveryPick: 'Select date range & registered email to receive encrypted PDF',
    passwordRule: 'Typically PAN (UPPERCASE) + DOB (DDMMYYYY), or your chosen KFintech PIN.',
    passwordExample: 'ABCDE1234F15081995',
    usesPanDobHelper: true,
    steps: [
      'Visit KFintech CAS request page and select Detailed Statement.',
      'Provide PAN, registered email, and verification code to receive PDF.',
      'Download the PDF and enter your PAN+DOB or PIN password on the right.',
    ],
  },
};

export function CasGuidedFlow({
  casFile,
  onSelectFile,
  casPassword,
  onChangePassword,
  sessionPin,
  onChangeSessionPin,
  parsingCas,
  casProgress,
  hasLoadedHoldings,
  onParseCas,
}: {
  casFile: File | null;
  onSelectFile: (file: File | null) => void;
  casPassword: string;
  onChangePassword: (next: string) => void;
  sessionPin: string;
  onChangeSessionPin: (next: string) => void;
  parsingCas: boolean;
  casProgress: CasParseProgress | null;
  hasLoadedHoldings: boolean;
  onParseCas: () => void;
}) {
  const [portal, setPortal] = useState<CasPortalId>('mfcentral');
  const [showCasPwd, setShowCasPwd] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [helperPan, setHelperPan] = useState('');
  const [helperDob, setHelperDob] = useState('');

  const guide = PORTAL_GUIDES[portal];
  const step1Done = Boolean(casFile) || hasLoadedHoldings;
  const step2Done = Boolean(casFile);
  const step3Ready = Boolean(casFile && casPassword.trim().length > 0);
  const cleanPan = helperPan.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  const cleanDob = helperDob.replace(/[^0-9]/g, '').slice(0, 8);
  const previewFormula =
    cleanPan && cleanDob ? `${cleanPan}${cleanDob}` : guide.passwordExample;

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped && (dropped.type === 'application/pdf' || /\.pdf$/i.test(dropped.name))) {
      onSelectFile(dropped);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Interactive Live 3-Step Pipeline Tracker */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {[
          {
            num: '01',
            title: 'Get Detailed CAS PDF',
            sub: step1Done ? 'PDF ready on device' : `Use ${guide.label} (pick Detailed)`,
            done: step1Done,
            active: !step2Done,
          },
          {
            num: '02',
            title: 'Select / Drop PDF',
            sub: casFile
              ? `${casFile.name} (${Math.max(1, Math.round(casFile.size / 1024))} KB)`
              : 'Runs locally via pdfjs-dist',
            done: step2Done,
            active: !step2Done,
          },
          {
            num: '03',
            title: 'Unlock & X-Ray Locally',
            sub: hasLoadedHoldings
              ? 'Holdings decrypted into vault'
              : step3Ready
                ? 'Ready — click Decrypt below'
                : 'Enter CAS PDF password',
            done: hasLoadedHoldings,
            active: step2Done && !hasLoadedHoldings,
          },
        ].map((st) => (
          <div
            key={st.num}
            className={`rounded-lg border px-3.5 py-2.5 flex items-start gap-2.5 transition-colors ${
              st.done
                ? 'border-[var(--ad-positive)]/40 bg-[var(--ad-positive-soft)]'
                : st.active
                  ? 'border-[var(--ad-blue-border)] bg-[var(--ad-blue-soft)]'
                  : 'border-[var(--ad-rule)] bg-[var(--ad-paper)]/60'
            }`}
          >
            <span
              className={`artha-mono text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                st.done
                  ? 'bg-[var(--ad-positive)]/20 text-[var(--ad-positive)]'
                  : st.active
                    ? 'bg-[var(--ad-blue-fill)] text-white'
                    : 'bg-[var(--ad-tile)] text-[var(--ad-muted)]'
              }`}
            >
              {st.done ? '✓' : st.num}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--ad-ink)]">{st.title}</p>
              <p className="artha-mono text-[10px] text-[var(--ad-graphite)] truncate">{st.sub}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Interactive Portal Guide */}
        <div className="lg:col-span-6 artha-tile flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="artha-eyebrow">INTERACTIVE CAS FETCH GUIDE</p>
            <span className="artha-pill text-[10px]">
              <Reicon icon={ShieldCheck} size={12} />
              Zero-PAN Server Rule
            </span>
          </div>

          {/* Portal Selector Pills */}
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Choose CAS source portal">
            {(['mfcentral', 'cams', 'kfintech'] as CasPortalId[]).map((pid) => {
              const p = PORTAL_GUIDES[pid];
              const selected = portal === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setPortal(pid)}
                  className={`artha-chip text-xs ${selected ? 'active' : ''}`}
                >
                  <span>{p.label}</span>
                  <span className="text-[10px] opacity-75">· {p.badge}</span>
                </button>
              );
            })}
          </div>

          {/* Selected Portal Instructions */}
          <div className="rounded-lg border border-[var(--ad-rule)] bg-[var(--ad-paper)]/65 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--ad-ink)]">
                How to download from {guide.label}
              </span>
              <a
                href={guide.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-[var(--ad-blue)] hover:underline inline-flex items-center gap-1"
              >
                {guide.ctaLabel} <Reicon icon={ArrowRightUp} size={13} />
              </a>
            </div>

            <div className="grid grid-cols-1 gap-1.5 text-[11px] artha-mono">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-[var(--ad-positive-soft)] text-[var(--ad-positive)]">
                  ✓ Pick: Detailed CAS
                </span>
                <span className="px-1.5 py-0.5 rounded bg-[var(--ad-critical-soft)] text-[var(--ad-critical)]">
                  ✕ Skip Summary CAS
                </span>
              </div>
              <p className="text-[var(--ad-graphite)]">{guide.statementPick}</p>
              <p className="text-[var(--ad-muted)]">{guide.deliveryPick}</p>
            </div>

            <ol className="text-xs text-[var(--ad-ink)] space-y-1.5 list-decimal pl-4 pt-1 border-t border-[var(--ad-rule)]/70">
              {guide.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>

          {/* Interactive Password Formula Helper */}
          <div className="rounded-lg border border-[var(--ad-blue-border)] bg-[var(--ad-blue-soft)] p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--ad-blue)]">
              <Reicon icon={Key} size={14} />
              <span>{guide.label} Password Formula</span>
            </div>
            <p className="text-[11px] text-[var(--ad-graphite)] leading-relaxed">
              {guide.passwordRule}
            </p>
            {guide.usesPanDobHelper && (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center pt-1">
                <input
                  type="text"
                  maxLength={10}
                  value={helperPan}
                  onChange={(e) => setHelperPan(e.target.value)}
                  placeholder="PAN (e.g. ABCDE1234F)"
                  aria-label="Password helper sample PAN"
                  className="artha-input text-xs sm:col-span-4 uppercase font-mono"
                />
                <input
                  type="text"
                  maxLength={8}
                  value={helperDob}
                  onChange={(e) => setHelperDob(e.target.value)}
                  placeholder="DOB DDMMYYYY"
                  aria-label="Password helper sample DOB"
                  className="artha-input text-xs sm:col-span-4 font-mono"
                />
                <button
                  type="button"
                  onClick={() => onChangePassword(previewFormula)}
                  disabled={!cleanPan || cleanDob.length < 8}
                  className="artha-btn-outline text-[11px] px-2.5 sm:col-span-4"
                >
                  Apply to Box
                </button>
              </div>
            )}
            <p className="artha-mono text-[10px] text-[var(--ad-muted)]">
              Format preview: <span className="text-[var(--ad-ink)]">{previewFormula}</span>
            </p>
          </div>
        </div>

        {/* Right: Drag-and-Drop CAS PDF Picker & Decrypt */}
        <div className="lg:col-span-6 flex flex-col gap-4">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`cursor-pointer rounded-xl border-2 border-dashed p-5 flex flex-col items-center justify-center text-center gap-2 transition-colors min-h-[156px] ${
              dragActive
                ? 'border-[var(--ad-blue)] bg-[var(--ad-blue-soft)]'
                : casFile
                  ? 'border-[var(--ad-positive)]/50 bg-[var(--ad-positive-soft)]'
                  : 'border-[var(--ad-rule)] bg-[var(--ad-paper)]/70 hover:border-[var(--ad-blue)]'
            }`}
          >
            <input
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => onSelectFile(e.target.files?.[0] ?? null)}
              className="artha-sr"
            />
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                casFile
                  ? 'bg-[var(--ad-positive)]/15 text-[var(--ad-positive)]'
                  : 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)]'
              }`}
            >
              <Reicon icon={casFile ? CheckCircle : FilePdf} size={20} />
            </div>
            {casFile ? (
              <>
                <p className="artha-mono text-xs font-medium text-[var(--ad-ink)] max-w-full truncate px-2">
                  {casFile.name}
                </p>
                <p className="artha-mono text-[11px] text-[var(--ad-positive)]">
                  {(casFile.size / 1024).toFixed(1)} KB attached · Click or drop another PDF to replace
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-medium text-[var(--ad-ink)]">
                  Drop CAMS / KFintech / MFCentral CAS PDF here
                </p>
                <p className="text-xs text-[var(--ad-muted)]">
                  or <span className="text-[var(--ad-blue)] underline">browse from device</span> · PDF never leaves your browser
                </p>
              </>
            )}
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Step 2 · CAS PDF Password</span>
              <div className="relative">
                <input
                  type={showCasPwd ? 'text' : 'password'}
                  value={casPassword}
                  onChange={(e) => onChangePassword(e.target.value)}
                  placeholder="PAN + DOB / Mailback password"
                  className="artha-input pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowCasPwd((v) => !v)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center text-[var(--ad-muted)] hover:text-[var(--ad-ink)]"
                  aria-label={showCasPwd ? 'Hide CAS password' : 'Show CAS password'}
                >
                  <Reicon icon={showCasPwd ? EyeOff : Eye} size={16} />
                </button>
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="artha-eyebrow">Optional Session PIN (4–6 digits)</span>
              <div className="relative">
                <input
                  type="password"
                  maxLength={6}
                  value={sessionPin}
                  onChange={(e) => onChangeSessionPin(e.target.value)}
                  placeholder="Leave blank for memory-only key mode"
                  className="artha-input pr-10"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ad-muted)] pointer-events-none">
                  <Reicon icon={Lock} size={15} />
                </span>
              </div>
            </label>
          </div>

          <button
            type="button"
            onClick={onParseCas}
            disabled={parsingCas || !casFile}
            className="artha-btn w-full"
          >
            <Reicon icon={Upload} size={16} />
            {parsingCas ? 'Decrypting CAS Locally…' : 'Decrypt & Analyze CAS Locally'}
          </button>

          {parsingCas && casProgress && (
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={casProgress.pct}
              aria-label="CAS PDF parsing progress"
              className="artha-tile p-3 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between text-xs artha-mono">
                <span className="text-[var(--ad-ink)]">{casProgress.message}</span>
                <span className="text-[var(--ad-blue)] font-semibold">{casProgress.pct}%</span>
              </div>
              <div className="w-full h-2 rounded-full bg-[var(--ad-rule)] overflow-hidden">
                <div
                  className="h-full bg-[var(--ad-blue-fill)] transition-[width] duration-150"
                  style={{ width: `${casProgress.pct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
