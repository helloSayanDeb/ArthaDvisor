'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRightUp,
  CheckCircle,
  Clock,
  InfoCircle,
  Lock,
  Plus,
  Refresh,
  ShieldCheck,
  ShieldLock,
  Trash,
  Unlock,
  Upload,
} from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { Reicon } from '@/components/icons/Reicon';
import { parseCasPdf } from '@/features/portfolio-xray/helpers/casParser';
import {
  decryptVaultData,
  encryptVaultData,
  formatVaultCountdown,
  getVaultRemainingMs,
  purgeVault,
  readVaultEnvelopeMeta,
  startIdleTimer,
} from '@/features/portfolio-xray/helpers/ephemeralVault';
import {
  computePortfolioXRayBreakdown,
  matchHoldingToDisclosure,
} from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import {
  exportPortfolioHoldingsCsv,
  parsePortfolioCsv,
  parsePortfolioJson,
} from '@/features/portfolio-xray/helpers/portfolioImportExport';
import {
  CsvExportButton,
  PrintDossierButton,
  PrintDossierHeader,
} from '@/features/reports';
import { calculateReturnCorrelationMatrix } from '@/lib/finance/quant';
import { formatDateIn, formatInr, formatInrCompact, formatPct } from '@/lib/formatters';
import { verifyAndParseHoldingsWorkbook } from '@/lib/ingestion/holdingsVerifier';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import { auditPortfolioXRay } from '@/lib/verification/portfolioAuditor';
import type { CorrelationMatrixResult } from '@/types/finance';
import type { FundHoldingsDocument, HoldingsManifest } from '@/types/holdings';
import type { MfNavSeriesResponse, MfSchemeSummary } from '@/types/mf';
import type { PortfolioHoldingItem } from '@/types/portfolio';

type ActiveTab = 'holdings' | 'overlap' | 'allocation' | 'correlation' | 'audit';
type InputTab = 'cas' | 'manual' | 'import';

const SAMPLE_PORTFOLIO: PortfolioHoldingItem[] = [
  {
    id: 'sample-122639',
    folioNumber: '12345678 / 90',
    schemeCode: 122639,
    isin: 'INF879O01027',
    schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    amcName: 'PPFAS Mutual Fund',
    planType: 'Direct',
    category: 'Equity Scheme - Flexi Cap Fund',
    units: 2800,
    nav: 89.0,
    navDate: '2026-10-31',
    costValue: 205000,
    marketValue: 249200,
    xirrPct: 16.4,
    transactions: [],
  },
  {
    id: 'sample-118989',
    folioNumber: '99887766 / 12',
    schemeCode: 118989,
    isin: 'INF179K01BB8',
    schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
    amcName: 'HDFC Mutual Fund',
    planType: 'Direct',
    category: 'Equity Scheme - Flexi Cap Fund',
    units: 120,
    nav: 1875.0,
    navDate: '2026-10-31',
    costValue: 185000,
    marketValue: 225000,
    xirrPct: 15.1,
    transactions: [],
  },
  {
    id: 'sample-120716',
    folioNumber: '33445566 / 01',
    schemeCode: 120716,
    isin: 'INF789F01XA0',
    schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    amcName: 'UTI Mutual Fund',
    planType: 'Direct',
    category: 'Other Scheme - Index Funds',
    units: 1100,
    nav: 165.4,
    navDate: '2026-10-31',
    costValue: 160000,
    marketValue: 181940,
    xirrPct: 13.2,
    transactions: [],
  },
];

export function PortfolioXRayWorkspace() {
  const { setActiveScheme, buildToolUrl } = useSchemeContext();

  const [holdings, setHoldings] = useState<PortfolioHoldingItem[]>([]);
  const [investorName, setInvestorName] = useState<string | null>(null);
  const [statementPeriod, setStatementPeriod] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');

  // Vault / security state
  const [sessionPin, setSessionPin] = useState('');
  const sessionPinRef = useRef('');
  const [vaultLocked, setVaultLocked] = useState(false);
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [remainingMs, setRemainingMs] = useState<number>(0);

  const updateSessionPin = useCallback((nextPin: string) => {
    sessionPinRef.current = nextPin;
    setSessionPin(nextPin);
  }, []);

  // Input tabs & forms
  const [inputTab, setInputTab] = useState<InputTab>('cas');
  const [activeTab, setActiveTab] = useState<ActiveTab>('holdings');

  // CAS upload state
  const [casFile, setCasFile] = useState<File | null>(null);
  const [casPassword, setCasPassword] = useState('');
  const [parsingCas, setParsingCas] = useState(false);

  // Manual builder state
  const [manualScheme, setManualScheme] = useState<MfSchemeSummary | null>(null);
  const [manualMarketVal, setManualMarketVal] = useState(100000);
  const [manualCostVal, setManualCostVal] = useState(85000);
  const [manualPlan, setManualPlan] = useState<'Direct' | 'Regular'>('Direct');

  // Import state
  const [importText, setImportText] = useState('');

  // Holdings disclosures & manifest
  const [manifest, setManifest] = useState<HoldingsManifest | null>(null);
  const [disclosureDocs, setDisclosureDocs] = useState<FundHoldingsDocument[]>([]);
  const [manualUploadHoldingId, setManualUploadHoldingId] = useState<string | null>(null);
  const [selectedOverlapPairIdx, setSelectedOverlapPairIdx] = useState(0);

  // Live Correlation matrix state
  const [correlation, setCorrelation] = useState<CorrelationMatrixResult | null>(null);
  const [corrLoading, setCorrLoading] = useState(false);
  const [corrError, setCorrError] = useState('');

  const persistToVault = useCallback(
    async (
      nextHoldings: PortfolioHoldingItem[],
      nextInvestor: string | null,
      nextPeriod: string | null,
      pinOverride?: string,
    ) => {
      if (nextHoldings.length === 0) {
        purgeVault();
        setRemainingMs(0);
        return;
      }
      try {
        await encryptVaultData(
          {
            holdings: nextHoldings,
            investorName: nextInvestor,
            statementPeriod: nextPeriod,
          },
          pinOverride ?? sessionPinRef.current,
        );
        setRemainingMs(getVaultRemainingMs());
        setVaultLocked(false);
      } catch (err) {
        console.warn('Vault encryption skipped:', err);
      }
    },
    [],
  );

  // Restore ephemeral vault on mount + start 6h idle timer
  useEffect(() => {
    const meta = readVaultEnvelopeMeta();
    if (meta) {
      if (meta.pinProtected) {
        Promise.resolve().then(() => {
          setVaultLocked(true);
          setRemainingMs(getVaultRemainingMs());
        });
      } else {
        decryptVaultData<{
          holdings: PortfolioHoldingItem[];
          investorName: string | null;
          statementPeriod: string | null;
        }>().then((restored) => {
          if (restored?.holdings?.length) {
            setHoldings(restored.holdings);
            setInvestorName(restored.investorName ?? null);
            setStatementPeriod(restored.statementPeriod ?? null);
            setRemainingMs(getVaultRemainingMs());
            setStatusMsg('Restored encrypted portfolio from active tab session.');
          }
        });
      }
    }

    const stopTimer = startIdleTimer(
      () => {
        setHoldings([]);
        setInvestorName(null);
        setStatementPeriod(null);
        setVaultLocked(false);
        setRemainingMs(0);
        setStatusMsg('Session automatically purged after 6 hours of inactivity.');
      },
      (rem) => setRemainingMs(rem),
    );
    return () => stopTimer();
  }, []);

  // Load holdings manifest
  useEffect(() => {
    fetch('/api/holdings/manifest')
      .then((r) => (r.ok ? r.json() : null))
      .then((m: HoldingsManifest | null) => {
        if (m && m.amcStatuses) setManifest(m);
      })
      .catch(() => undefined);
  }, []);

  // Fetch matching disclosure documents when holdings change
  useEffect(() => {
    const codes = Array.from(
      new Set(
        holdings
          .map((h) => h.schemeCode)
          .filter((c): c is number => typeof c === 'number' && c > 0),
      ),
    );
    if (codes.length === 0) return;

    let cancelled = false;
    Promise.all(
      codes.map(async (code) => {
        try {
          const res = await fetch(`/api/holdings/${code}`);
          if (!res.ok) return null;
          const doc = (await res.json()) as FundHoldingsDocument;
          return doc && Array.isArray(doc.holdings) ? doc : null;
        } catch {
          return null;
        }
      }),
    ).then((fetched) => {
      if (cancelled) return;
      const valid = fetched.filter((d): d is FundHoldingsDocument => d !== null);
      if (valid.length > 0) {
        setDisclosureDocs((prev) => {
          const map = new Map<number, FundHoldingsDocument>();
          for (const d of prev) map.set(d.schemeCode, d);
          for (const d of valid) map.set(d.schemeCode, d);
          return Array.from(map.values());
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [holdings]);

  async function handleUnlockVault() {
    setErrorMsg('');
    const restored = await decryptVaultData<{
      holdings: PortfolioHoldingItem[];
      investorName: string | null;
      statementPeriod: string | null;
    }>(unlockPinInput);
    if (!restored) {
      setErrorMsg('Incorrect Session Lock PIN or vault expired.');
      return;
    }
    setHoldings(restored.holdings ?? []);
    setInvestorName(restored.investorName ?? null);
    setStatementPeriod(restored.statementPeriod ?? null);
    updateSessionPin(unlockPinInput);
    setUnlockPinInput('');
    setVaultLocked(false);
    setRemainingMs(getVaultRemainingMs());
    setStatusMsg('Vault decrypted in local browser memory.');
  }

  async function handleApplySessionPin() {
    setErrorMsg('');
    const clean = sessionPin.trim();
    if (clean.length > 0 && clean.length < 4) {
      setErrorMsg('Session Lock PIN must be 4–6 digits (or leave blank to disable PIN lock).');
      return;
    }
    if (holdings.length > 0) {
      await persistToVault(holdings, investorName, statementPeriod, clean);
      setStatusMsg(
        clean.length > 0
          ? 'Portfolio re-encrypted in sessionStorage with PBKDF2 Session Lock PIN.'
          : 'Switched vault to tab-ephemeral AES-GCM key mode.',
      );
    }
  }

  function handleLockVaultNow() {
    if (!sessionPinRef.current.trim()) return;
    setHoldings([]);
    setInvestorName(null);
    setStatementPeriod(null);
    setCorrelation(null);
    updateSessionPin('');
    setVaultLocked(true);
    setStatusMsg('Session vault locked. Enter your PIN to decrypt.');
  }

  function handlePurgeNow() {
    purgeVault();
    setHoldings([]);
    setInvestorName(null);
    setStatementPeriod(null);
    setWarnings([]);
    setCorrelation(null);
    setVaultLocked(false);
    updateSessionPin('');
    setRemainingMs(0);
    setStatusMsg('All encrypted session holdings and in-memory portfolio state purged.');
  }

  async function handleParseCas() {
    if (!casFile) {
      setErrorMsg('Select a CAMS / KFintech CAS PDF file first.');
      return;
    }
    setParsingCas(true);
    setErrorMsg('');
    setStatusMsg('');
    setWarnings([]);
    try {
      const buf = new Uint8Array(await casFile.arrayBuffer());
      const parsed = await parseCasPdf(buf, casPassword);
      setWarnings(parsed.warnings);
      if (parsed.holdings.length > 0) {
        // Encrypt and persist to sessionStorage BEFORE updating investor UI state so DOM + vault stay atomic
        await persistToVault(parsed.holdings, parsed.investorName, parsed.statementPeriod);
        setHoldings(parsed.holdings);
        setInvestorName(parsed.investorName);
        setStatementPeriod(parsed.statementPeriod);
        setStatusMsg(
          `Parsed ${parsed.holdings.length} active holding(s) locally inside browser AES-GCM vault.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CAS PDF.');
    } finally {
      setParsingCas(false);
    }
  }

  async function handleAddManual() {
    if (!manualScheme) {
      setErrorMsg('Search and select a mutual fund scheme first.');
      return;
    }
    setErrorMsg('');
    const item: PortfolioHoldingItem = {
      id: `manual-${manualScheme.schemeCode}-${Date.now()}`,
      folioNumber: 'MANUAL',
      schemeCode: manualScheme.schemeCode,
      isin: manualScheme.isinGrowth ?? null,
      schemeName: manualScheme.schemeName,
      amcName: manualScheme.amcName ?? '',
      planType:
        manualScheme.planType !== 'Unknown'
          ? manualScheme.planType
          : manualPlan,
      category: manualScheme.category ?? classifySchemeName(manualScheme.schemeName).optionType,
      units: 0,
      nav: 0,
      navDate: new Date().toISOString().slice(0, 10),
      costValue: Math.max(0, manualCostVal),
      marketValue: Math.max(1, manualMarketVal),
      xirrPct: null,
      transactions: [],
    };
    const next = [...holdings, item];
    setHoldings(next);
    setActiveScheme(manualScheme);
    setManualScheme(null);
    await persistToVault(next, investorName, statementPeriod);
    setStatusMsg(`Added ${item.schemeName} to encrypted session.`);
  }

  async function handleRemoveHolding(id: string) {
    const next = holdings.filter((h) => h.id !== id);
    setHoldings(next);
    await persistToVault(next, investorName, statementPeriod);
  }

  async function handleLoadSample() {
    setErrorMsg('');
    setWarnings([]);
    setHoldings(SAMPLE_PORTFOLIO);
    setInvestorName('Sample Portfolio');
    setStatementPeriod('Baseline SEBI Snapshot');
    await persistToVault(SAMPLE_PORTFOLIO, 'Sample Portfolio', 'Baseline SEBI Snapshot');
    setStatusMsg('Loaded 3-fund sample portfolio into AES-GCM encrypted sessionStorage.');
  }

  async function handleImportPayload() {
    setErrorMsg('');
    setWarnings([]);
    const trimmed = importText.trim();
    if (!trimmed) {
      setErrorMsg('Paste CSV or JSON portfolio data first.');
      return;
    }
    try {
      const parsed = trimmed.startsWith('{') || trimmed.startsWith('[')
        ? parsePortfolioJson(trimmed)
        : parsePortfolioCsv(trimmed);
      setHoldings(parsed.holdings);
      setInvestorName(parsed.investorName);
      setStatementPeriod(parsed.statementPeriod);
      setWarnings(parsed.warnings);
      await persistToVault(parsed.holdings, parsed.investorName, parsed.statementPeriod);
      setStatusMsg(`Imported ${parsed.holdings.length} holding(s) cleanly.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse import payload.');
    }
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setImportText(text);
    setInputTab('import');
  }

  async function handleManualDisclosureUpload(
    e: ChangeEvent<HTMLInputElement>,
    holding: PortfolioHoldingItem,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const parsed = verifyAndParseHoldingsWorkbook(buf);
      if (!parsed.verification.passed) {
        setErrorMsg(
          `Uploaded disclosure rejected by verifier: ${parsed.verification.warnings.join('; ')}`,
        );
        return;
      }
      const fallbackCode =
        9_000_000 +
        Math.abs(
          Array.from(holding.id).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7),
        );
      const schemeCode = holding.schemeCode ?? fallbackCode;
      const customDoc: FundHoldingsDocument = {
        schemeCode,
        isinGrowth: holding.isin,
        schemeName: holding.schemeName,
        amcId: 'custom-upload',
        amcName: holding.amcName || 'User Uploaded AMC Disclosure',
        category: holding.category,
        disclosureDate:
          parsed.detectedDisclosureDate ?? new Date().toISOString().slice(0, 10),
        sourceLabel: `Manual Client Disclosure (${file.name})`,
        lastCheckedAt: new Date().toISOString(),
        verification: parsed.verification,
        holdings: parsed.holdings,
      };
      setDisclosureDocs((prev) => [
        ...prev.filter((d) => d.schemeCode !== schemeCode),
        customDoc,
      ]);
      setManualUploadHoldingId(null);
      setStatusMsg(
        `Verified & loaded ${parsed.holdings.length} underlying holdings from ${file.name}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to read disclosure file.');
    }
  }

  async function runLiveCorrelationMatrix() {
    const coded = holdings.filter(
      (h): h is PortfolioHoldingItem & { schemeCode: number } =>
        typeof h.schemeCode === 'number' && h.schemeCode > 0,
    );
    if (coded.length < 2) {
      setCorrError('At least 2 schemes with AMFI scheme codes are needed to compute live NAV correlation.');
      return;
    }
    setCorrLoading(true);
    setCorrError('');
    try {
      const seriesList = await Promise.all(
        coded.slice(0, 8).map(async (h) => {
          const res = await fetch(`/api/mf/${h.schemeCode}`);
          if (!res.ok) throw new Error(`Failed NAV fetch for ${h.schemeCode} (${res.status})`);
          const json: MfNavSeriesResponse = await res.json();
          return {
            schemeCode: h.schemeCode,
            schemeName: h.schemeName,
            series: json.navSeries,
          };
        }),
      );
      setCorrelation(calculateReturnCorrelationMatrix(seriesList));
    } catch (err) {
      setCorrError(err instanceof Error ? err.message : 'Failed to compute correlation matrix.');
    } finally {
      setCorrLoading(false);
    }
  }

  const breakdown = useMemo(
    () => computePortfolioXRayBreakdown(holdings, disclosureDocs),
    [holdings, disclosureDocs],
  );

  const auditFindings = useMemo(
    () => auditPortfolioXRay(holdings, breakdown.overlapPairs, correlation ?? undefined),
    [holdings, breakdown.overlapPairs, correlation],
  );

  const totalCost = holdings.reduce((s, h) => s + h.costValue, 0);
  const totalValue = holdings.reduce((s, h) => s + h.marketValue, 0);
  const unrealizedGain = totalValue - totalCost;
  const disclosureDateLabel = breakdown.latestDisclosureDate
    ? formatDateIn(breakdown.latestDisclosureDate)
    : manifest?.generatedAt
      ? formatDateIn(manifest.generatedAt.slice(0, 10))
      : 'Awaiting disclosure';
  const disclosureStampText = `DISCLOSURE DATA: LAST UPDATED ON ${disclosureDateLabel.toUpperCase()} (PER LATEST SEBI MONTHLY DISCLOSURE)`;

  const selectedPair = breakdown.overlapPairs[selectedOverlapPairIdx] ?? breakdown.overlapPairs[0] ?? null;

  return (
    <div className="p-5 sm:p-8 max-w-6xl mx-auto">
      <PrintDossierHeader
        title="Portfolio X-Ray & Stock Overlap Dossier"
        subtitle={`${holdings.length} scheme(s) · Total Market Value ${formatInr(totalValue)} · 100% browser-local analysis`}
        disclosureStamp={disclosureStampText}
      />

      {/* Page Header & Ephemeral Security Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
        <div>
          <p className="ad-eyebrow mb-1.5">(03) // PORTFOLIO X-RAY &amp; OVERLAP ANALYZER</p>
          <h1 className="ad-display text-3xl sm:text-4xl">
            <span className="text-[var(--ad-muted)]">Ephemeral</span> Portfolio X-Ray
          </h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1.5 max-w-2xl">
            CAS PDF decryption, AES-GCM session encryption, stock overlap, market-cap breakup, and
            live AMFI NAV correlation — 100% inside your browser.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 ad-no-print">
          <div className="ad-pill self-start sm:self-auto" role="status" aria-live="polite">
            <Reicon icon={Clock} size={13} />
            <span>
              {holdings.length > 0 && remainingMs > 0
                ? `AUTO-PURGE IN ${formatVaultCountdown(remainingMs)}`
                : 'AES-GCM 6H VAULT READY'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {holdings.length > 0 && sessionPin.trim().length >= 4 && (
              <button
                type="button"
                onClick={handleLockVaultNow}
                className="ad-btn-outline text-xs"
              >
                <Reicon icon={Lock} size={14} />
                Lock Vault
              </button>
            )}
            <button
              type="button"
              onClick={handlePurgeNow}
              disabled={holdings.length === 0 && !vaultLocked}
              className="ad-btn-outline text-xs text-[var(--ad-critical)] border-[var(--ad-critical)]/30"
            >
              <Reicon icon={Trash} size={14} />
              Purge Session Now
            </button>
            <PrintDossierButton />
          </div>
        </div>
      </div>

      {/* Prominent SEBI Disclosure Stamp */}
      <div
        data-testid="disclosure-stamp"
        className="ad-tile mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--ad-blue-soft)] border-[var(--ad-blue-border)]"
      >
        <div className="flex items-center gap-2 text-xs ad-mono text-[var(--ad-blue)]">
          <Reicon icon={ShieldCheck} size={16} />
          <span>{disclosureStampText}</span>
        </div>
        {manifest?.lastCheckedAt && (
          <span className="ad-mono text-[11px] text-[var(--ad-graphite)]">
            CRON CHECKED: {manifest.lastCheckedAt.slice(0, 16).replace('T', ' ')} UTC ·{' '}
            {Object.keys(manifest.amcStatuses).length} AMFI AMCs INDEXED
          </span>
        )}
      </div>

      {/* PIN Unlock Prompt if session was PIN-locked */}
      {vaultLocked && (
        <div className="ad-sheet mb-6 border-[var(--ad-blue)] bg-[var(--ad-blue-soft)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Reicon icon={ShieldLock} size={22} className="text-[var(--ad-blue)] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-medium text-sm">Encrypted Session Vault Locked</h2>
                <p className="text-xs text-[var(--ad-graphite)] mt-0.5">
                  Enter your 4–6 digit Session Lock PIN to decrypt holdings from sessionStorage, or
                  purge to start fresh.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={unlockPinInput}
                onChange={(e) => setUnlockPinInput(e.target.value)}
                placeholder="Session PIN"
                className="ad-input w-36"
                aria-label="Unlock Session PIN"
              />
              <button type="button" onClick={handleUnlockVault} className="ad-btn text-xs">
                <Reicon icon={Unlock} size={14} />
                Unlock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Input / Builder Sheet */}
      <section className="ad-sheet mb-6 ad-no-print" aria-label="Portfolio input options">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--ad-rule)] pb-4 mb-5">
          <div className="flex flex-wrap gap-2" role="tablist">
            {(
              [
                { id: 'cas', label: '1. Guided CAS PDF (Browser-Local)' },
                { id: 'manual', label: '2. Manual Fund Builder' },
                { id: 'import', label: '3. CSV / JSON Import' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={inputTab === t.id}
                onClick={() => setInputTab(t.id)}
                className={`ad-chip text-xs ${inputTab === t.id ? 'active' : ''}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button type="button" onClick={handleLoadSample} className="ad-btn-outline text-xs">
            Load Sample 3-Fund Portfolio
          </button>
        </div>

        {inputTab === 'cas' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 ad-tile flex flex-col gap-3">
              <p className="ad-eyebrow">OFFICIAL GUIDED CAS WORKFLOW (ZERO-PAN SERVER RULE)</p>
              <p className="text-xs text-[var(--ad-graphite)] leading-relaxed">
                SEBI/RBI rules prohibit fetching personal mutual fund holdings using only a PAN
                without OTP. Request your official CAS PDF directly and drop it here — decryption
                runs 100% locally via <code className="ad-mono">pdfjs-dist</code>.
              </p>
              <ol className="text-xs text-[var(--ad-ink)] space-y-2 list-decimal pl-4">
                <li>
                  Request a <strong>Detailed CAS</strong> (Summary or Detailed PDF) via{' '}
                  <a
                    href="https://www.camsonline.com/Investors/Statements/Consolidated-Account-Statement"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--ad-blue)] underline inline-flex items-center gap-0.5"
                  >
                    CAMS Online <Reicon icon={ArrowRightUp} size={12} />
                  </a>
                  ,{' '}
                  <a
                    href="https://mfs.kfintech.com/investor/General/ConsolidatedAccountStatement"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--ad-blue)] underline inline-flex items-center gap-0.5"
                  >
                    KFintech <Reicon icon={ArrowRightUp} size={12} />
                  </a>
                  , or{' '}
                  <a
                    href="https://www.mfcentral.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--ad-blue)] underline inline-flex items-center gap-0.5"
                  >
                    MFCentral <Reicon icon={ArrowRightUp} size={12} />
                  </a>
                  .
                </li>
                <li>Download the password-protected PDF from your email inbox.</li>
                <li>Select the PDF below and enter your CAS password (never leaves your tab).</li>
              </ol>
            </div>

            <div className="lg:col-span-7 flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5 cursor-pointer">
                  <span className="ad-eyebrow">CAS PDF File</span>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={(e) => setCasFile(e.target.files?.[0] ?? null)}
                    className="sr-only"
                  />
                  <span className="ad-input flex items-center justify-between gap-2 text-xs py-2.5 hover:border-[var(--ad-blue)] transition-colors">
                    <span className="truncate ad-mono text-[var(--ad-ink)]">
                      {casFile ? casFile.name : 'Choose CAMS / KFintech PDF…'}
                    </span>
                    <span className="ad-pill text-[10px] shrink-0">Browse</span>
                  </span>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="ad-eyebrow">CAS PDF Password</span>
                  <input
                    type="password"
                    value={casPassword}
                    onChange={(e) => setCasPassword(e.target.value)}
                    placeholder="PAN + DOB / Mailback password"
                    className="ad-input"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                <label className="flex flex-col gap-1.5">
                  <span className="ad-eyebrow">Optional Session Lock PIN (4–6 digits)</span>
                  <div className="relative">
                    <input
                      type="password"
                      maxLength={6}
                      value={sessionPin}
                      onChange={(e) => updateSessionPin(e.target.value)}
                      placeholder="Leave blank for tab-key mode"
                      className="ad-input pr-9"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--ad-muted)]">
                      <Reicon icon={Lock} size={15} />
                    </span>
                  </div>
                </label>

                <button
                  type="button"
                  onClick={handleParseCas}
                  disabled={parsingCas || !casFile}
                  className="ad-btn"
                >
                  <Reicon icon={Upload} size={16} />
                  {parsingCas ? 'Decrypting CAS Locally…' : 'Decrypt & Analyze CAS Locally'}
                </button>
              </div>
            </div>
          </div>
        )}

        {inputTab === 'manual' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
              <span className="ad-eyebrow block mb-1.5">Search Scheme (AMFI / MFAPI)</span>
              <SchemeSearchCombobox value={manualScheme} onChange={setManualScheme} />
            </div>
            <label className="md:col-span-2 flex flex-col gap-1.5">
              <span className="ad-eyebrow">Current Value (₹)</span>
              <NumericInput
                min={100}
                step={1000}
                value={manualMarketVal}
                onValueChange={setManualMarketVal}
                className="ad-input"
              />
            </label>
            <label className="md:col-span-2 flex flex-col gap-1.5">
              <span className="ad-eyebrow">Cost Value (₹)</span>
              <NumericInput
                min={0}
                step={1000}
                value={manualCostVal}
                onValueChange={setManualCostVal}
                className="ad-input"
              />
            </label>
            <div className="md:col-span-2 flex flex-col gap-1.5">
              <span className="ad-eyebrow">Plan</span>
              <BlueprintSelect
                ariaLabel="Manual Holding Plan"
                value={manualPlan}
                onChange={(v) => setManualPlan(v as 'Direct' | 'Regular')}
                options={[
                  { value: 'Direct', label: 'Direct' },
                  { value: 'Regular', label: 'Regular' },
                ]}
              />
            </div>
            <div className="md:col-span-2">
              <button
                type="button"
                onClick={handleAddManual}
                disabled={!manualScheme}
                className="ad-btn w-full"
              >
                <Reicon icon={Plus} size={16} />
                Add Fund
              </button>
            </div>
          </div>
        )}

        {inputTab === 'import' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="ad-eyebrow">
                Paste RFC-4180 CSV or JSON (`ParsedCasResult` / holdings array)
              </span>
              <label className="ad-btn-outline text-xs cursor-pointer">
                <Reicon icon={Upload} size={14} />
                Upload .csv / .json File
                <input
                  type="file"
                  accept=".csv,.json,text/csv,application/json"
                  onChange={handleImportFile}
                  className="ad-sr"
                />
              </label>
            </div>
            <textarea
              rows={5}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="schemeCode,schemeName,folioNumber,isin,amcName,planType,category,units,nav,navDate,costValue,marketValue&#10;122639,&quot;Parag Parikh Flexi Cap Fund - Direct Plan - Growth&quot;,..."
              className="ad-input font-mono text-xs min-h-[110px]"
            />
            <div className="flex justify-end">
              <button type="button" onClick={handleImportPayload} className="ad-btn text-xs">
                Parse &amp; Load Portfolio
              </button>
            </div>
          </div>
        )}

        {holdings.length > 0 && inputTab !== 'cas' && (
          <div className="mt-4 pt-4 border-t border-[var(--ad-rule)] flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 flex-1 min-w-[200px] max-w-xs">
              <span className="ad-eyebrow text-[10px]">Optional Session Lock PIN (4–6 digits)</span>
              <input
                type="password"
                maxLength={6}
                value={sessionPin}
                onChange={(e) => updateSessionPin(e.target.value)}
                placeholder="Protect manual/sample session"
                className="ad-input text-xs"
              />
            </label>
            <button type="button" onClick={handleApplySessionPin} className="ad-btn-outline text-xs">
              <Reicon icon={Lock} size={14} />
              Apply Session PIN
            </button>
          </div>
        )}

        {(errorMsg || statusMsg || warnings.length > 0) && (
          <div className="mt-4 space-y-2" role="status" aria-live="polite">
            {errorMsg && (
              <p className="text-xs px-3 py-2 rounded bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border border-[var(--ad-critical)]/25">
                {errorMsg}
              </p>
            )}
            {statusMsg && (
              <p className="text-xs px-3 py-2 rounded bg-[var(--ad-positive-soft)] text-[var(--ad-positive)] border border-[var(--ad-positive)]/25">
                {statusMsg}
              </p>
            )}
            {warnings.map((w, i) => (
              <p
                key={i}
                className="text-xs px-3 py-2 rounded bg-[var(--ad-warning-soft)] text-[var(--ad-warning)] border border-[var(--ad-warning)]/25"
              >
                {w}
              </p>
            ))}
          </div>
        )}
      </section>

      {/* Main Analytics Section */}
      {holdings.length === 0 ? (
        <div className="ad-sheet text-center py-14">
          <p className="ad-eyebrow mb-2">NO ACTIVE PORTFOLIO LOADED</p>
          <p className="text-sm text-[var(--ad-graphite)] max-w-md mx-auto mb-5">
            Upload your CAMS/KFintech CAS PDF locally, build a portfolio manually, or load the
            sample 3-fund portfolio above to inspect stock overlap, market-cap distribution, and
            live NAV correlations.
          </p>
          <button type="button" onClick={handleLoadSample} className="ad-btn">
            Load Sample 3-Fund Portfolio
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="ad-sheet">
              <p className="ad-eyebrow">TOTAL MARKET VALUE</p>
              <p className="ad-num text-2xl font-semibold text-[var(--ad-blue)] mt-1">
                {formatInr(totalValue)}
              </p>
              <p className="ad-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {holdings.length} scheme(s) · {investorName ?? 'Session Portfolio'}
              </p>
            </div>
            <div className="ad-sheet">
              <p className="ad-eyebrow">COST / UNREALIZED GAIN</p>
              <p className="ad-num text-2xl font-semibold mt-1">
                {totalCost > 0 ? formatInrCompact(unrealizedGain) : '—'}
              </p>
              <p className="ad-mono text-[11px] text-[var(--ad-muted)] mt-1">
                Cost Basis: {totalCost > 0 ? formatInr(totalCost) : 'Not in CAS'}
              </p>
            </div>
            <div className="ad-sheet">
              <p className="ad-eyebrow">DISCLOSURE COVERAGE</p>
              <p className="ad-num text-2xl font-semibold mt-1">
                {breakdown.mappedCount} / {holdings.length}
              </p>
              <p className="ad-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {totalValue > 0
                  ? `${((breakdown.mappedValue / totalValue) * 100).toFixed(0)}% of value mapped`
                  : '—'}
              </p>
            </div>
            <div className="ad-sheet">
              <p className="ad-eyebrow">MAX PAIRWISE OVERLAP</p>
              <p className="ad-num text-2xl font-semibold mt-1">
                {breakdown.overlapPairs[0] ? formatPct(breakdown.overlapPairs[0].overlapPct, 1) : '—'}
              </p>
              <p className="ad-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {statementPeriod ?? 'Active tab AES-GCM vault'}
              </p>
            </div>
          </div>

          {/* Analytics Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 ad-no-print">
            <div className="flex flex-wrap gap-2" role="tablist">
              {(
                [
                  { id: 'holdings', label: 'Holdings & Plans' },
                  { id: 'overlap', label: 'Stock Overlap' },
                  { id: 'allocation', label: 'Market-Cap & Sectors' },
                  { id: 'correlation', label: 'Live NAV Correlation' },
                  { id: 'audit', label: `Local Audit (${auditFindings.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`ad-chip text-xs ${activeTab === tab.id ? 'active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportPortfolioHoldingsCsv(holdings)}
                className="ad-btn-outline text-xs"
              >
                Export Holdings CSV
              </button>
            </div>
          </div>

          {/* TAB 1: Holdings & Plan Hygiene */}
          {activeTab === 'holdings' && (
            <div className="ad-sheet overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2.5 pr-4 ad-eyebrow">Scheme</th>
                    <th className="text-left py-2.5 pr-4 ad-eyebrow">Plan</th>
                    <th className="text-right py-2.5 pr-4 ad-eyebrow">Cost (₹)</th>
                    <th className="text-right py-2.5 pr-4 ad-eyebrow">Value (₹)</th>
                    <th className="text-right py-2.5 pr-4 ad-eyebrow">Weight</th>
                    <th className="text-right py-2.5 ad-eyebrow ad-no-print">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h) => {
                    const weight = totalValue > 0 ? (h.marketValue / totalValue) * 100 : 0;
                    const hasDisclosure = matchHoldingToDisclosure(h, disclosureDocs) !== null;
                    return (
                      <tr key={h.id} className="border-b border-[var(--ad-rule)]/60">
                        <td className="py-3 pr-4">
                          <p className="font-medium text-[var(--ad-ink)]">{h.schemeName}</p>
                          <p className="ad-mono text-[11px] text-[var(--ad-muted)]">
                            {h.schemeCode ? `#${h.schemeCode}` : 'No AMFI code'} · Folio {h.folioNumber}
                            {h.xirrPct !== null ? ` · XIRR ${h.xirrPct}%` : ''}
                          </p>
                          {!hasDisclosure && (
                            <div className="mt-1.5 flex items-center gap-2 ad-no-print">
                              <span className="ad-mono text-[10px] text-[var(--ad-warning)]">
                                No cached SEBI disclosure
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setManualUploadHoldingId(
                                    manualUploadHoldingId === h.id ? null : h.id,
                                  )
                                }
                                className="text-[11px] text-[var(--ad-blue)] underline min-h-[44px] px-1"
                              >
                                Upload AMC .xlsx
                              </button>
                            </div>
                          )}
                          {manualUploadHoldingId === h.id && (
                            <div className="mt-2 ad-no-print">
                              <label className="ad-btn-outline text-[11px] px-3 min-h-[36px] inline-flex items-center gap-2 cursor-pointer">
                                <input
                                  type="file"
                                  accept=".xlsx,.xls,.csv"
                                  onChange={(e) => handleManualDisclosureUpload(e, h)}
                                  className="sr-only"
                                />
                                <span>Select .xlsx / .csv</span>
                              </label>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`ad-pill text-[10px] ${
                              h.planType === 'Regular'
                                ? 'bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border-[var(--ad-critical)]/25'
                                : ''
                            }`}
                          >
                            {h.planType}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-right ad-num">
                          {h.costValue > 0 ? formatInr(h.costValue) : '—'}
                        </td>
                        <td className="py-3 pr-4 text-right ad-num font-medium">
                          {formatInr(h.marketValue)}
                        </td>
                        <td className="py-3 pr-4 text-right ad-num">{weight.toFixed(1)}%</td>
                        <td className="py-3 text-right ad-no-print">
                          <div className="inline-flex items-center gap-1">
                            {h.schemeCode && (
                              <Link
                                href={buildToolUrl('/quant-lab/rolling-returns', {
                                  schemeCode: h.schemeCode,
                                  schemeName: h.schemeName,
                                  planType: h.planType,
                                  optionType: 'Growth',
                                })}
                                className="ad-btn-outline text-[11px] px-2.5"
                              >
                                Quant
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveHolding(h.id)}
                              className="ad-circ text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
                              aria-label={`Remove ${h.schemeName}`}
                            >
                              <Reicon icon={Trash} size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 2: Stock Overlap */}
          {activeTab === 'overlap' && (
            <div className="space-y-6">
              {breakdown.overlapPairs.length === 0 ? (
                <div className="ad-sheet text-sm text-[var(--ad-graphite)]">
                  Map at least 2 equity schemes with SEBI monthly disclosures (or upload AMC `.xlsx`
                  files in the Holdings tab) to compute stock-level overlap. You can also use{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('correlation')}
                    className="text-[var(--ad-blue)] underline min-h-[44px] px-1"
                  >
                    Live NAV Correlation Matrix
                  </button>{' '}
                  for 100% of AMFI schemes.
                </div>
              ) : (
                <>
                  <div className="ad-sheet overflow-x-auto">
                    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                      <div>
                        <p className="ad-eyebrow">PAIRWISE EQUITY INTERSECTION</p>
                        <h2 className="font-medium text-base">Scheme Stock Overlap Pairs</h2>
                      </div>
                      <CsvExportButton
                        filename="arthadvisor-stock-overlap.csv"
                        rows={breakdown.overlapPairs.map((p) => ({
                          schemeA: p.schemeNameA,
                          schemeB: p.schemeNameB,
                          overlapPct: p.overlapPct,
                          commonStocks: p.commonStockCount,
                          disclosureDateA: p.disclosureDateA,
                          disclosureDateB: p.disclosureDateB,
                        }))}
                      />
                    </div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-[var(--ad-rule)]">
                          <th className="text-left py-2 pr-4 ad-eyebrow">Scheme A</th>
                          <th className="text-left py-2 pr-4 ad-eyebrow">Scheme B</th>
                          <th className="text-right py-2 pr-4 ad-eyebrow">Common Stocks</th>
                          <th className="text-right py-2 pr-4 ad-eyebrow">Overlap %</th>
                          <th className="text-right py-2 ad-eyebrow ad-no-print">Inspect</th>
                        </tr>
                      </thead>
                      <tbody>
                        {breakdown.overlapPairs.map((pair, idx) => (
                          <tr key={`${pair.schemeCodeA}-${pair.schemeCodeB}`} className="border-b border-[var(--ad-rule)]/60">
                            <td className="py-2.5 pr-4 text-xs">{pair.schemeNameA}</td>
                            <td className="py-2.5 pr-4 text-xs">{pair.schemeNameB}</td>
                            <td className="py-2.5 pr-4 text-right ad-num">{pair.commonStockCount}</td>
                            <td
                              className={`py-2.5 pr-4 text-right ad-num font-semibold ${
                                pair.overlapPct >= 35 ? 'text-[var(--ad-warning)]' : 'text-[var(--ad-blue)]'
                              }`}
                            >
                              {formatPct(pair.overlapPct, 1)}
                            </td>
                            <td className="py-2.5 text-right ad-no-print">
                              <button
                                type="button"
                                onClick={() => setSelectedOverlapPairIdx(idx)}
                                className={`ad-chip text-xs ${selectedOverlapPairIdx === idx ? 'active' : ''}`}
                              >
                                Stocks
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {selectedPair && (
                    <div className="ad-sheet overflow-x-auto">
                      <p className="ad-eyebrow mb-1">COMMON UNDERLYING STOCKS</p>
                      <h3 className="font-medium text-sm mb-3">
                        {selectedPair.schemeNameA} × {selectedPair.schemeNameB} (
                        {selectedPair.overlapPct.toFixed(1)}% overlap · Disclosures{' '}
                        {formatDateIn(selectedPair.disclosureDateA)} /{' '}
                        {formatDateIn(selectedPair.disclosureDateB)})
                      </h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[var(--ad-rule)]">
                            <th className="text-left py-2 pr-3 ad-eyebrow">Stock / ISIN</th>
                            <th className="text-left py-2 pr-3 ad-eyebrow">Sector</th>
                            <th className="text-right py-2 pr-3 ad-eyebrow">Fund A %</th>
                            <th className="text-right py-2 pr-3 ad-eyebrow">Fund B %</th>
                            <th className="text-right py-2 ad-eyebrow">Min Overlap %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedPair.commonStocks.map((st) => (
                            <tr key={st.isin} className="border-b border-[var(--ad-rule)]/50">
                              <td className="py-2 pr-3">
                                <span className="font-medium">{st.instrumentName}</span>{' '}
                                <span className="ad-mono text-[10px] text-[var(--ad-muted)]">
                                  {st.isin}
                                </span>
                              </td>
                              <td className="py-2 pr-3 text-[var(--ad-graphite)]">{st.sector}</td>
                              <td className="py-2 pr-3 text-right ad-num">{st.weightA.toFixed(2)}%</td>
                              <td className="py-2 pr-3 text-right ad-num">{st.weightB.toFixed(2)}%</td>
                              <td className="py-2 text-right ad-num font-semibold text-[var(--ad-blue)]">
                                {st.overlapWeight.toFixed(2)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {breakdown.topStocks.length > 0 && (
                    <BlueprintChartFrame
                      title="Top Underlying Stocks (Weighted Portfolio Exposure %)"
                      chartType="bar"
                      yAxisFormat="pct"
                      csvFilename="arthadvisor-top-stocks.csv"
                      data={breakdown.topStocks.slice(0, 12).map((s) => ({
                        label: s.instrumentName.replace(/\s+Ltd\.?$/i, ''),
                        weightPct: s.portfolioWeightPct,
                      }))}
                      series={[{ key: 'weightPct', name: 'Portfolio Weight %', color: 'var(--ad-blue)' }]}
                    />
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 3: Market Cap & Sector Breakup */}
          {activeTab === 'allocation' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <BlueprintChartFrame
                title="Market-Cap & Asset Breakup (%)"
                chartType="bar"
                yAxisFormat="pct"
                csvFilename="arthadvisor-market-cap.csv"
                data={breakdown.marketCapSplit.map((m) => ({
                  label: m.label,
                  weightPct: m.weightPct,
                }))}
                series={[{ key: 'weightPct', name: 'Share (%)', color: 'var(--ad-blue)' }]}
              />
              <BlueprintChartFrame
                title="Sector Allocation (%)"
                chartType="bar"
                yAxisFormat="pct"
                csvFilename="arthadvisor-sectors.csv"
                data={breakdown.sectorSplit.slice(0, 10).map((s) => ({
                  label: s.sector.slice(0, 18),
                  weightPct: s.weightPct,
                }))}
                series={[{ key: 'weightPct', name: 'Share (%)', color: 'var(--ad-ink)' }]}
              />
            </div>
          )}

          {/* TAB 4: Live 100% AMFI NAV Return Correlation Matrix */}
          {activeTab === 'correlation' && (
            <div className="ad-sheet">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <p className="ad-eyebrow">100% LIVE AMFI COVERAGE</p>
                  <h2 className="font-medium text-base">
                    Daily Log-Return Correlation Matrix
                  </h2>
                  <p className="text-xs text-[var(--ad-graphite)]">
                    Computes pairwise Pearson correlation across overlapping historical trading days
                    directly from live MFAPI NAV series.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={runLiveCorrelationMatrix}
                  disabled={corrLoading}
                  className="ad-btn text-xs"
                >
                  <Reicon icon={Refresh} size={15} />
                  {corrLoading ? 'Fetching Live NAVs…' : 'Compute Live Correlation'}
                </button>
              </div>

              {corrError && (
                <p className="text-xs text-[var(--ad-critical)] mb-3">{corrError}</p>
              )}

              {correlation ? (
                <div className="overflow-x-auto">
                  <p className="ad-mono text-[11px] text-[var(--ad-muted)] mb-3">
                    OVERLAPPING TRADING DAYS (MIN PAIR): {correlation.overlappingDays}
                  </p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ad-rule)]">
                        <th className="text-left py-2 pr-3 ad-eyebrow">Fund</th>
                        {correlation.schemeNames.map((n, i) => (
                          <th key={i} className="text-right py-2 px-2 ad-eyebrow max-w-[140px] truncate">
                            F{i + 1}: {n.slice(0, 16)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {correlation.matrix.map((row, i) => (
                        <tr key={i} className="border-b border-[var(--ad-rule)]/60">
                          <td className="py-2 pr-3 font-medium">
                            F{i + 1}: {correlation.schemeNames[i]}
                          </td>
                          {row.map((val, j) => (
                            <td
                              key={j}
                              className={`py-2 px-2 text-right ad-mono ${
                                i === j
                                  ? 'text-[var(--ad-muted)]'
                                  : val > 0.88
                                    ? 'text-[var(--ad-warning)] font-semibold'
                                    : 'text-[var(--ad-ink)]'
                              }`}
                            >
                              {val.toFixed(2)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-[var(--ad-muted)] py-6 text-center">
                  Click &ldquo;Compute Live Correlation&rdquo; to evaluate how your funds move
                  together.
                </p>
              )}
            </div>
          )}

          {/* TAB 5: Local Portfolio Audit */}
          {activeTab === 'audit' && (
            <div className="space-y-3">
              {auditFindings.map((f) => {
                const badgeClass =
                  f.severity === 'critical'
                    ? 'bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border-[var(--ad-critical)]/25'
                    : f.severity === 'warning'
                      ? 'bg-[var(--ad-warning-soft)] text-[var(--ad-warning)] border-[var(--ad-warning)]/25'
                      : f.severity === 'opportunity'
                        ? 'bg-[var(--ad-blue-soft)] text-[var(--ad-blue)] border-[var(--ad-blue-border)]'
                        : 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)] border-[var(--ad-positive)]/25';

                const Icon =
                  f.severity === 'critical' || f.severity === 'warning'
                    ? AlertTriangle
                    : f.severity === 'pass'
                      ? CheckCircle
                      : InfoCircle;

                return (
                  <div key={f.id} className="ad-sheet flex items-start gap-4">
                    <div className={`p-2 rounded-lg border shrink-0 ${badgeClass}`}>
                      <Reicon icon={Icon} size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className={`ad-pill text-[10px] ${badgeClass}`}>{f.severity}</span>
                        <span className="ad-mono text-[11px] text-[var(--ad-muted)]">{f.code}</span>
                        {f.metricLabel && (
                          <span className="ad-mono text-xs font-medium text-[var(--ad-blue)] ml-auto">
                            {f.metricLabel}
                          </span>
                        )}
                      </div>
                      <h3 className="font-medium text-sm">{f.title}</h3>
                      <p className="text-xs text-[var(--ad-graphite)] mt-1">{f.detail}</p>
                      <p className="text-xs text-[var(--ad-ink)] mt-2">
                        <strong>Recommendation:</strong> {f.recommendation}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Full Architectural Print Dossier (prints all analytics tabs regardless of active tab) */}
          <section className="ad-print-only mt-8 pt-6 border-t border-[var(--ad-rule)] space-y-6">
            <div>
              <p className="ad-eyebrow">Full Architectural Dossier · All Analytics</p>
              <h2 className="text-lg font-medium mt-1">Portfolio X-Ray Complete Report</h2>
              <p className="text-xs text-[var(--ad-graphite)] mt-0.5">
                {holdings.length} schemes · Total Valuation {formatInr(totalValue)} · Net Return {totalCost > 0 ? `${(((totalValue - totalCost) / totalCost) * 100).toFixed(2)}%` : '—'}
              </p>
            </div>

            {activeTab !== 'audit' && auditFindings.length > 0 && (
              <div>
                <h3 className="text-sm font-medium mb-2">Portfolio Audit Findings ({auditFindings.length})</h3>
                <div className="space-y-2 text-xs">
                  {auditFindings.map((f) => (
                    <div key={f.id} className="border-b border-[var(--ad-rule)]/50 pb-1.5">
                      <p className="font-medium">[{f.severity.toUpperCase()}] {f.title}</p>
                      <p className="text-[var(--ad-graphite)]">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
