'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bank,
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
} from 'reicon-react';
import { BlueprintChartFrame } from '@/components/BlueprintChartFrame';
import { BlueprintSelect } from '@/components/BlueprintSelect';
import { MetricTooltip } from '@/components/MetricTooltip';
import { NumericInput } from '@/components/NumericInput';
import { SchemeSearchCombobox } from '@/components/SchemeSearchCombobox';
import { Reicon } from '@/components/icons/Reicon';
import { CasGuidedFlow } from '@/features/portfolio-xray/components/CasGuidedFlow';
import { ImportPortfolioTab } from '@/features/portfolio-xray/components/ImportPortfolioTab';
import { parseCasPdf, type CasParseProgress } from '@/features/portfolio-xray/helpers/casParser';
import {
  decryptVaultData,
  encryptVaultData,
  formatVaultCountdown,
  getVaultRemainingMs,
  hasActiveEphemeralKey,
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
import { extractDisclosuresFromAnyPayload } from '@/lib/ingestion/disclosureFileExtractor';
import { matchExtractedTitleToAmfiScheme } from '@/lib/ingestion/schemeMatcher';
import { amcNameToSlug, classifySchemeName } from '@/lib/mf/amfiParser';
import { useSchemeContext } from '@/lib/schemeContext';
import { auditPortfolioXRay } from '@/lib/verification/portfolioAuditor';
import type { CorrelationMatrixResult } from '@/types/finance';
import type { FundHoldingsDocument, HoldingsManifest } from '@/types/holdings';
import type { MfNavSeriesResponse, MfSchemeSummary } from '@/types/mf';
import type { EncryptedVaultPayload, PortfolioHoldingItem } from '@/types/portfolio';

type ActiveTab = 'holdings' | 'overlap' | 'allocation' | 'debt' | 'correlation' | 'audit';
type InputTab = 'cas' | 'manual' | 'import';

const AMC_BRAND_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/parag\s*parikh|\bppfas\b/i, 'ppfas'],
  [/white\s*oak|whiteoak/i, 'whiteoak-capital'],
  [/aditya\s*birla|\babsl\b/i, 'aditya-birla-sun-life'],
  [/mirae\s*asset/i, 'mirae-asset'],
  [/motilal\s*oswal/i, 'motilal-oswal'],
  [/icici\s*pru/i, 'icici-prudential'],
  [/nippon\s*india|reliance\s+mutual/i, 'nippon-india'],
  [/kotak\s*mahindra|\bkotak\b/i, 'kotak-mahindra'],
  [/franklin\s*templeton|\bfranklin\b/i, 'franklin-templeton'],
  [/canara\s*robeco/i, 'canara-robeco'],
  [/mahindra\s*manulife/i, 'mahindra-manulife'],
  [/baroda\s*bnp|\bbaroda\b/i, 'baroda-bnp-paribas'],
  [/bank\s*of\s*india|\bboi\b/i, 'bank-of-india'],
  [/bajaj\s*finserv|\bbajaj\b/i, 'bajaj-finserv'],
  [/jio\s*blackrock|jioblackrock/i, 'jio-blackrock'],
  [/360\s*one|\biifl\b/i, '360-one'],
  [/zerodha/i, 'zerodha-case'],
  [/angel\s*one/i, 'angel-one'],
  [/old\s*bridge/i, 'old-bridge'],
  [/the\s*wealth\s*company/i, 'the-wealth-company'],
  [/jm\s*financial/i, 'jm-financial'],
  [/il\s*&\s*fs|\bilfs\b/i, 'il-fs-idf'],
  [/pgim\s*india|\bpgim\b/i, 'pgim-india'],
  [/bandhan|\bidfc\b/i, 'bandhan'],
  [/sundaram|principal/i, 'sundaram'],
  [/\bhsbc\b|l\s*&\s*t/i, 'hsbc'],
  [/\bquantum\b/i, 'quantum'],
  [/\bquant\b/i, 'quant'],
];

/**
 * Resolves an AMC slug across schemeIndex, holding amcName, and schemeName brand prefixes
 * so CSV/manual holdings without cached disclosures or amcName still link to their AMC portal.
 */
function resolveHoldingAmcSlug(
  holding: PortfolioHoldingItem,
  manifest: HoldingsManifest | null,
): string {
  const indexMeta = holding.schemeCode
    ? manifest?.schemeIndex[String(holding.schemeCode)]
    : undefined;
  if (indexMeta?.amcId) return indexMeta.amcId;

  const directSlug = amcNameToSlug(holding.amcName || '');
  if (directSlug && (!manifest || manifest.amcStatuses[directSlug])) {
    return directSlug;
  }

  const probe = `${holding.amcName || ''} ${holding.schemeName || ''}`.trim();
  for (const [pattern, slug] of AMC_BRAND_ALIASES) {
    if (pattern.test(probe) && (!manifest || manifest.amcStatuses[slug])) {
      return slug;
    }
  }

  if (manifest) {
    const cleanProbe = probe.toLowerCase();
    const sortedStatuses = Object.values(manifest.amcStatuses).sort(
      (a, b) => b.amcName.length - a.amcName.length,
    );
    for (const status of sortedStatuses) {
      const brand = status.amcName
        .replace(/mutual fund/gi, '')
        .replace(/\(idf\)/gi, '')
        .trim()
        .toLowerCase()
        .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (brand.length >= 2 && new RegExp(`(^|[^a-z0-9])${brand}([^a-z0-9]|$)`, 'i').test(cleanProbe)) {
        return status.amcId;
      }
    }
  }

  return directSlug;
}

const MANUAL_DISCLOSURE_PREFIX = 'Manual Client Disclosure';

function isManualClientDisclosure(doc: FundHoldingsDocument): boolean {
  return typeof doc.sourceLabel === 'string' && doc.sourceLabel.startsWith(MANUAL_DISCLOSURE_PREFIX);
}

function sanitizeRestoredDisclosures(docs: unknown): FundHoldingsDocument[] {
  if (!Array.isArray(docs)) return [];
  return docs.filter(
    (d): d is FundHoldingsDocument =>
      Boolean(
        d &&
          typeof d === 'object' &&
          typeof (d as FundHoldingsDocument).schemeCode === 'number' &&
          Array.isArray((d as FundHoldingsDocument).holdings),
      ),
  );
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

function getHoldingDisclosureCode(item: PortfolioHoldingItem): number {
  return (
    item.schemeCode ??
    9_000_000 +
      Math.abs(Array.from(item.id).reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 7))
  );
}

function pruneDisclosuresForHoldings(
  docs: FundHoldingsDocument[],
  nextHoldings: PortfolioHoldingItem[],
): FundHoldingsDocument[] {
  if (nextHoldings.length === 0) return [];
  return docs.filter((doc) =>
    nextHoldings.some(
      (h) =>
        matchHoldingToDisclosure(h, [doc]) !== null ||
        getHoldingDisclosureCode(h) === doc.schemeCode,
    ),
  );
}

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
  const appliedPinRef = useRef('');
  const [isVaultPinProtected, setIsVaultPinProtected] = useState(false);
  const [vaultLocked, setVaultLocked] = useState(false);
  const [unlockPinInput, setUnlockPinInput] = useState('');
  const [remainingMs, setRemainingMs] = useState<number>(0);

  // Input tabs & forms
  const [inputTab, setInputTab] = useState<InputTab>('cas');
  const [activeTab, setActiveTab] = useState<ActiveTab>('holdings');

  // CAS upload state
  const [casFile, setCasFile] = useState<File | null>(null);
  const [casPassword, setCasPassword] = useState('');
  const [parsingCas, setParsingCas] = useState(false);
  const [casProgress, setCasProgress] = useState<CasParseProgress | null>(null);

  // Manual builder state
  const [manualScheme, setManualScheme] = useState<MfSchemeSummary | null>(null);
  const [manualMarketVal, setManualMarketVal] = useState(100000);
  const [manualCostVal, setManualCostVal] = useState(85000);
  const [manualPlan, setManualPlan] = useState<'Direct' | 'Regular'>('Direct');

  // Import state
  const [importText, setImportText] = useState('');

  // Holdings disclosures & manifest
  const [manifest, setManifest] = useState<HoldingsManifest | null>(null);
  const [manifestReady, setManifestReady] = useState(false);
  const [disclosureDocs, setDisclosureDocs] = useState<FundHoldingsDocument[]>([]);
  const disclosureDocsRef = useRef<FundHoldingsDocument[]>([]);
  const [manualUploadHoldingId, setManualUploadHoldingId] = useState<string | null>(null);
  const [selectedOverlapPairIdx, setSelectedOverlapPairIdx] = useState(0);

  useEffect(() => {
    disclosureDocsRef.current = disclosureDocs;
  }, [disclosureDocs]);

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
      docsOverride?: FundHoldingsDocument[],
    ) => {
      if (nextHoldings.length === 0) {
        purgeVault();
        appliedPinRef.current = '';
        setIsVaultPinProtected(false);
        setRemainingMs(0);
        return;
      }
      const effectivePin = (pinOverride !== undefined ? pinOverride : appliedPinRef.current).trim();
      const docsToPersist = docsOverride ?? disclosureDocsRef.current;
      const basePayload: EncryptedVaultPayload = {
        holdings: nextHoldings,
        investorName: nextInvestor,
        statementPeriod: nextPeriod,
      };
      const markVaultPersisted = () => {
        appliedPinRef.current = effectivePin;
        setIsVaultPinProtected(effectivePin.length > 0);
        setRemainingMs(getVaultRemainingMs());
        setVaultLocked(false);
      };
      try {
        await encryptVaultData(
          docsToPersist.length > 0
            ? { ...basePayload, disclosureDocs: docsToPersist }
            : basePayload,
          effectivePin,
        );
        markVaultPersisted();
      } catch (err) {
        if (isQuotaExceededError(err) && docsToPersist.length > 0) {
          const manualOnlyDocs = docsToPersist.filter(isManualClientDisclosure);
          if (manualOnlyDocs.length > 0 && manualOnlyDocs.length < docsToPersist.length) {
            try {
              await encryptVaultData(
                { ...basePayload, disclosureDocs: manualOnlyDocs },
                effectivePin,
              );
              markVaultPersisted();
              return;
            } catch (manualErr) {
              if (!isQuotaExceededError(manualErr)) {
                console.warn('Vault encryption skipped:', manualErr);
                return;
              }
            }
          }
          try {
            await encryptVaultData(basePayload, effectivePin);
            markVaultPersisted();
            return;
          } catch (fallbackErr) {
            console.warn('Vault encryption skipped:', fallbackErr);
            return;
          }
        }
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
          setIsVaultPinProtected(true);
          setVaultLocked(true);
          setRemainingMs(getVaultRemainingMs());
        });
      } else if (!hasActiveEphemeralKey()) {
        purgeVault();
        appliedPinRef.current = '';
        Promise.resolve().then(() => {
          setIsVaultPinProtected(false);
          setStatusMsg(
            'Unpinned memory-key session cleared on reload. Set a 4–6 digit Session Lock PIN to persist encrypted data across refreshes.',
          );
        });
      } else {
        decryptVaultData<EncryptedVaultPayload>().then((restored) => {
          if (restored?.holdings?.length) {
            const restoredDocs = sanitizeRestoredDisclosures(restored.disclosureDocs);
            disclosureDocsRef.current = restoredDocs;
            appliedPinRef.current = '';
            setIsVaultPinProtected(false);
            setHoldings(restored.holdings);
            setInvestorName(restored.investorName ?? null);
            setStatementPeriod(restored.statementPeriod ?? null);
            setDisclosureDocs(restoredDocs);
            setRemainingMs(getVaultRemainingMs());
            setStatusMsg('Restored encrypted portfolio from active tab session.');
          }
        });
      }
    }

    const stopTimer = startIdleTimer(
      () => {
        disclosureDocsRef.current = [];
        appliedPinRef.current = '';
        setIsVaultPinProtected(false);
        setHoldings([]);
        setInvestorName(null);
        setStatementPeriod(null);
        setDisclosureDocs([]);
        setManualUploadHoldingId(null);
        setWarnings([]);
        setCorrelation(null);
        setVaultLocked(false);
        setSessionPin('');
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
      .catch(() => undefined)
      .finally(() => setManifestReady(true));
  }, []);

  // Fetch matching disclosure documents when holdings change
  useEffect(() => {
    if (!manifestReady) return;
    const hasIndex = Boolean(manifest && Object.keys(manifest.schemeIndex).length > 0);
    const codes = Array.from(
      new Set(
        holdings
          .map((h) => h.schemeCode)
          .filter(
            (c): c is number =>
              typeof c === 'number' &&
              c > 0 &&
              (!hasIndex || Boolean(manifest?.schemeIndex[String(c)])) &&
              !disclosureDocsRef.current.some(
                (d) => d.schemeCode === c && isManualClientDisclosure(d),
              ),
          ),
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
          for (const d of valid) {
            const existing = map.get(d.schemeCode);
            if (existing && isManualClientDisclosure(existing)) continue;
            map.set(d.schemeCode, d);
          }
          const next = Array.from(map.values());
          disclosureDocsRef.current = next;
          return next;
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [holdings, manifest, manifestReady]);

  async function handleUnlockVault() {
    setErrorMsg('');
    const cleanUnlockPin = unlockPinInput.trim();
    const restored = await decryptVaultData<EncryptedVaultPayload>(cleanUnlockPin);
    if (!restored) {
      if (!readVaultEnvelopeMeta()) {
        appliedPinRef.current = '';
        setIsVaultPinProtected(false);
        setVaultLocked(false);
        setSessionPin('');
        setUnlockPinInput('');
        setRemainingMs(0);
        setStatusMsg('');
        setErrorMsg('Vault session expired after 6 hours and was purged.');
        return;
      }
      setErrorMsg('Incorrect Session Lock PIN or vault expired.');
      return;
    }
    const restoredDocs = sanitizeRestoredDisclosures(restored.disclosureDocs);
    disclosureDocsRef.current = restoredDocs;
    setHoldings(restored.holdings ?? []);
    setInvestorName(restored.investorName ?? null);
    setStatementPeriod(restored.statementPeriod ?? null);
    setDisclosureDocs(restoredDocs);
    const meta = readVaultEnvelopeMeta();
    const pinActive = Boolean(meta?.pinProtected && cleanUnlockPin.length >= 4);
    appliedPinRef.current = pinActive ? cleanUnlockPin : '';
    setIsVaultPinProtected(pinActive);
    setSessionPin(pinActive ? cleanUnlockPin : '');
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
      await persistToVault(
        holdings,
        investorName,
        statementPeriod,
        clean,
        disclosureDocsRef.current,
      );
      setStatusMsg(
        clean.length > 0
          ? 'Portfolio re-encrypted in sessionStorage with PBKDF2 Session Lock PIN.'
          : 'Switched vault to tab-ephemeral AES-GCM key mode.',
      );
    }
  }

  function handleLockVaultNow() {
    const meta = readVaultEnvelopeMeta();
    if (!isVaultPinProtected || !appliedPinRef.current.trim() || !meta?.pinProtected) return;
    disclosureDocsRef.current = [];
    setHoldings([]);
    setInvestorName(null);
    setStatementPeriod(null);
    setDisclosureDocs([]);
    setManualUploadHoldingId(null);
    setCorrelation(null);
    appliedPinRef.current = '';
    setIsVaultPinProtected(false);
    setSessionPin('');
    setVaultLocked(true);
    setStatusMsg('Session vault locked. Enter your PIN to decrypt.');
  }

  function handlePurgeNow() {
    purgeVault();
    disclosureDocsRef.current = [];
    appliedPinRef.current = '';
    setIsVaultPinProtected(false);
    setHoldings([]);
    setInvestorName(null);
    setStatementPeriod(null);
    setDisclosureDocs([]);
    setManualUploadHoldingId(null);
    setWarnings([]);
    setCorrelation(null);
    setVaultLocked(false);
    setSessionPin('');
    setRemainingMs(0);
    setStatusMsg('All encrypted session holdings and in-memory portfolio state purged.');
  }

  async function handleParseCas() {
    if (!casFile) {
      setErrorMsg('Select a CAMS / KFintech CAS PDF file first.');
      return;
    }
    const cleanCasPin = sessionPin.trim();
    if (cleanCasPin.length > 0 && cleanCasPin.length < 4) {
      setErrorMsg('Session Lock PIN must be 4–6 digits (or leave blank for memory-only key mode).');
      return;
    }
    setParsingCas(true);
    setCasProgress({
      stage: 'opening',
      currentPage: 0,
      totalPages: 0,
      pct: 5,
      message: 'Reading CAS PDF bytes locally…',
    });
    setErrorMsg('');
    setStatusMsg('');
    setWarnings([]);
    try {
      const buf = new Uint8Array(await casFile.arrayBuffer());
      const parsed = await parseCasPdf(buf, casPassword, (p) => setCasProgress(p));
      setWarnings(parsed.warnings);
      if (parsed.holdings.length > 0) {
        const nextDocs = pruneDisclosuresForHoldings(disclosureDocsRef.current, parsed.holdings);
        disclosureDocsRef.current = nextDocs;
        // Encrypt and persist to sessionStorage BEFORE updating investor UI state so DOM + vault stay atomic
        await persistToVault(
          parsed.holdings,
          parsed.investorName,
          parsed.statementPeriod,
          cleanCasPin.length >= 4 ? cleanCasPin : undefined,
          nextDocs,
        );
        setHoldings(parsed.holdings);
        setInvestorName(parsed.investorName);
        setStatementPeriod(parsed.statementPeriod);
        setDisclosureDocs(nextDocs);
        setManualUploadHoldingId(null);
        setStatusMsg(
          `Parsed ${parsed.holdings.length} active holding(s) locally inside browser AES-GCM vault.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to parse CAS PDF.');
    } finally {
      setParsingCas(false);
      setCasProgress(null);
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
    await persistToVault(
      next,
      investorName,
      statementPeriod,
      undefined,
      disclosureDocsRef.current,
    );
    setStatusMsg(`Added ${item.schemeName} to encrypted session.`);
  }

  async function handleRemoveHolding(id: string) {
    const next = holdings.filter((h) => h.id !== id);
    const nextDocs = pruneDisclosuresForHoldings(disclosureDocsRef.current, next);
    disclosureDocsRef.current = nextDocs;
    setHoldings(next);
    setDisclosureDocs(nextDocs);
    if (next.length === 0 || manualUploadHoldingId === id) {
      setManualUploadHoldingId(null);
    }
    await persistToVault(next, investorName, statementPeriod, undefined, nextDocs);
  }

  async function handleLoadSample() {
    setErrorMsg('');
    setWarnings([]);
    const nextDocs = pruneDisclosuresForHoldings(disclosureDocsRef.current, SAMPLE_PORTFOLIO);
    disclosureDocsRef.current = nextDocs;
    setHoldings(SAMPLE_PORTFOLIO);
    setInvestorName('Sample Portfolio');
    setStatementPeriod('Baseline SEBI Snapshot');
    setDisclosureDocs(nextDocs);
    setManualUploadHoldingId(null);
    await persistToVault(
      SAMPLE_PORTFOLIO,
      'Sample Portfolio',
      'Baseline SEBI Snapshot',
      undefined,
      nextDocs,
    );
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
      const nextDocs = pruneDisclosuresForHoldings(disclosureDocsRef.current, parsed.holdings);
      disclosureDocsRef.current = nextDocs;
      setHoldings(parsed.holdings);
      setInvestorName(parsed.investorName);
      setStatementPeriod(parsed.statementPeriod);
      setDisclosureDocs(nextDocs);
      setManualUploadHoldingId(null);
      setWarnings(parsed.warnings);
      await persistToVault(
        parsed.holdings,
        parsed.investorName,
        parsed.statementPeriod,
        undefined,
        nextDocs,
      );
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
    try {
      if (e.target) e.target.value = '';
    } catch {
      // ignore read-only synthetic targets
    }
    if (!file) return;
    setErrorMsg('');
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const candidates = await extractDisclosuresFromAnyPayload(buf, { filename: file.name });
      const verifiedCandidates = candidates.filter((c) => c.parsed.verification.passed);

      if (verifiedCandidates.length === 0) {
        const reason =
          candidates[0]?.parsed.verification.warnings.join('; ') ??
          'Unsupported or empty disclosure file (supports .xlsx, .xls, .csv, .zip, or SEBI .pdf)';
        setErrorMsg(`Uploaded disclosure rejected by verifier: ${reason}`);
        return;
      }

      const fallbackSchemeCode = getHoldingDisclosureCode;

      const amcIdHint =
        resolveHoldingAmcSlug(holding, manifest) || 'custom-upload';

      // For multi-sheet workbooks / ZIPs, auto-match all portfolio schemes present in the upload
      const newDocs: FundHoldingsDocument[] = [];
      const portfolioCandidates = holdings.map((h) => ({
        schemeCode: fallbackSchemeCode(h),
        schemeName: h.schemeName,
        category: h.category,
        isinGrowth: h.isin,
      }));

      for (const cand of verifiedCandidates) {
        const title = cand.extractedSchemeTitle ?? cand.sheetName;
        const matched = matchExtractedTitleToAmfiScheme(title, portfolioCandidates, amcIdHint, 0.32);
        if (matched) {
          const item = holdings.find((h) => fallbackSchemeCode(h) === matched.canonicalSchemeCode);
          if (item && !newDocs.some((d) => d.schemeCode === matched.canonicalSchemeCode)) {
            newDocs.push({
              schemeCode: matched.canonicalSchemeCode,
              isinGrowth: item.isin,
              schemeName: item.schemeName,
              amcId: amcIdHint,
              amcName: item.amcName || 'User Uploaded AMC Disclosure',
              category: item.category,
              disclosureDate:
                cand.detectedDisclosureDate ?? new Date().toISOString().slice(0, 10),
              sourceLabel: `Manual Client Disclosure (${file.name})`,
              lastCheckedAt: new Date().toISOString(),
              verification: cand.parsed.verification,
              holdings: cand.parsed.holdings,
            });
          }
        }
      }

      // Always bind at least the clicked holding if no multi-sheet name match resolved it directly
      const targetCode = fallbackSchemeCode(holding);
      if (!newDocs.some((d) => d.schemeCode === targetCode)) {
        const bestCand = verifiedCandidates
          .slice()
          .sort((a, b) => b.parsed.verification.score - a.parsed.verification.score)[0];
        newDocs.push({
          schemeCode: targetCode,
          isinGrowth: holding.isin,
          schemeName: holding.schemeName,
          amcId: amcIdHint,
          amcName: holding.amcName || 'User Uploaded AMC Disclosure',
          category: holding.category,
          disclosureDate:
            bestCand.detectedDisclosureDate ?? new Date().toISOString().slice(0, 10),
          sourceLabel: `Manual Client Disclosure (${file.name})`,
          lastCheckedAt: new Date().toISOString(),
          verification: bestCand.parsed.verification,
          holdings: bestCand.parsed.holdings,
        });
      }

      const nextMap = new Map(disclosureDocsRef.current.map((d) => [d.schemeCode, d]));
      for (const doc of newDocs) nextMap.set(doc.schemeCode, doc);
      const nextDocs = Array.from(nextMap.values());
      disclosureDocsRef.current = nextDocs;
      setDisclosureDocs(nextDocs);
      setManualUploadHoldingId(null);
      await persistToVault(holdings, investorName, statementPeriod, undefined, nextDocs);
      setStatusMsg(
        newDocs.length > 1
          ? `Verified & mapped ${newDocs.length} schemes from ${file.name}.`
          : `Verified & loaded ${newDocs[0].holdings.length} underlying holdings from ${file.name}.`,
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
          <p className="artha-eyebrow mb-1.5">(03) // PORTFOLIO X-RAY &amp; OVERLAP ANALYZER</p>
          <h1 className="artha-display text-3xl sm:text-4xl">
            <span className="text-[var(--ad-muted)]">Ephemeral</span> Portfolio X-Ray
          </h1>
          <p className="text-sm text-[var(--ad-graphite)] mt-1.5 max-w-2xl">
            CAS PDF decryption, AES-GCM session encryption, stock overlap, market-cap breakup, and
            live AMFI NAV correlation — 100% inside your browser.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 artha-no-print">
          <div className="artha-pill self-start sm:self-auto" role="status" aria-live="polite">
            <Reicon icon={Clock} size={13} />
            <span>
              {holdings.length > 0 && remainingMs > 0
                ? `AUTO-PURGE IN ${formatVaultCountdown(remainingMs)}`
                : 'AES-GCM 6H VAULT READY'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {holdings.length > 0 && isVaultPinProtected && (
              <button
                type="button"
                onClick={handleLockVaultNow}
                className="artha-btn-outline text-xs"
              >
                <Reicon icon={Lock} size={14} />
                Lock Vault
              </button>
            )}
            <button
              type="button"
              onClick={handlePurgeNow}
              disabled={holdings.length === 0 && !vaultLocked}
              className="artha-btn-outline text-xs text-[var(--ad-critical)] border-[var(--ad-critical)]/30"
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
        className="artha-tile mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-[var(--ad-blue-soft)] border-[var(--ad-blue-border)]"
      >
        <div className="flex items-center gap-2 text-xs artha-mono text-[var(--ad-blue)]">
          <Reicon icon={ShieldCheck} size={16} />
          <span>{disclosureStampText}</span>
        </div>
        {manifest?.lastCheckedAt && (
          <span className="artha-mono text-[11px] text-[var(--ad-graphite)]">
            CRON CHECKED: {manifest.lastCheckedAt.slice(0, 16).replace('T', ' ')} UTC ·{' '}
            {Object.keys(manifest.amcStatuses).length} AMFI AMCs INDEXED
          </span>
        )}
      </div>

      {/* PIN Unlock Prompt if session was PIN-locked */}
      {vaultLocked && (
        <div className="artha-sheet mb-6 border-[var(--ad-blue)] bg-[var(--ad-blue-soft)]">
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
                className="artha-input w-36"
                aria-label="Unlock Session PIN"
              />
              <button type="button" onClick={handleUnlockVault} className="artha-btn text-xs">
                <Reicon icon={Unlock} size={14} />
                Unlock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Input / Builder Sheet */}
      <section className="artha-sheet mb-6 artha-no-print" aria-label="Portfolio input options">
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
                className={`artha-chip text-xs ${inputTab === t.id ? 'active' : ''}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button type="button" onClick={handleLoadSample} className="artha-btn-outline text-xs">
            Load Sample 3-Fund Portfolio
          </button>
        </div>

        {inputTab === 'cas' && (
          <CasGuidedFlow
            casFile={casFile}
            onSelectFile={setCasFile}
            casPassword={casPassword}
            onChangePassword={setCasPassword}
            sessionPin={sessionPin}
            onChangeSessionPin={setSessionPin}
            parsingCas={parsingCas}
            casProgress={casProgress}
            hasLoadedHoldings={holdings.length > 0}
            onParseCas={handleParseCas}
          />
        )}

        {inputTab === 'manual' && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
              <div className="md:col-span-6">
                <span className="artha-eyebrow block mb-1.5">Search Scheme (AMFI / MFAPI)</span>
                <SchemeSearchCombobox
                  value={manualScheme}
                  onChange={(s) => {
                    setManualScheme(s);
                    if (s && (s.planType === 'Direct' || s.planType === 'Regular')) {
                      setManualPlan(s.planType);
                    }
                  }}
                />
              </div>
              <label className="md:col-span-2 flex flex-col gap-1.5">
                <span className="artha-eyebrow">Current Value (₹)</span>
                <NumericInput
                  min={100}
                  step={1000}
                  value={manualMarketVal}
                  onValueChange={setManualMarketVal}
                  className="artha-input"
                />
              </label>
              <label className="md:col-span-2 flex flex-col gap-1.5">
                <span className="artha-eyebrow">Invested / Cost (₹)</span>
                <NumericInput
                  min={0}
                  step={1000}
                  value={manualCostVal}
                  onValueChange={setManualCostVal}
                  className="artha-input"
                />
              </label>
              <div className="md:col-span-2 flex flex-col gap-1.5">
                <span className="artha-eyebrow">Plan</span>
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
            </div>

            <div className="artha-tile p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs min-w-0 flex-1">
                {manualScheme ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="artha-pill text-[10px]">Ready to Add</span>
                    <span className="font-medium text-[var(--ad-ink)] truncate max-w-md">
                      {manualScheme.schemeName}
                    </span>
                    <span className="artha-mono text-[11px] text-[var(--ad-graphite)]">
                      {manualPlan} · Gain {manualMarketVal >= manualCostVal ? '+' : ''}
                      {formatInr(manualMarketVal - manualCostVal)}
                      {manualCostVal > 0
                        ? ` (${formatPct(((manualMarketVal - manualCostVal) / manualCostVal) * 100)})`
                        : ''}
                    </span>
                  </div>
                ) : (
                  <span className="artha-mono text-[var(--ad-muted)]">
                    Step 1: Search &amp; pick any Indian mutual fund scheme above, then click Add Fund to Portfolio.
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAddManual}
                disabled={!manualScheme}
                className="artha-btn shrink-0"
              >
                <Reicon icon={Plus} size={16} />
                Add Fund to Portfolio
              </button>
            </div>
          </div>
        )}

        {inputTab === 'import' && (
          <ImportPortfolioTab
            importText={importText}
            onChangeText={setImportText}
            onImportFile={handleImportFile}
            onImportPayload={handleImportPayload}
          />
        )}

        {holdings.length > 0 && inputTab !== 'cas' && (
          <div className="mt-4 pt-4 border-t border-[var(--ad-rule)] flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 flex-1 min-w-[200px] max-w-xs">
              <span className="artha-eyebrow text-[10px]">Optional Session Lock PIN (4–6 digits)</span>
              <input
                type="password"
                maxLength={6}
                value={sessionPin}
                onChange={(e) => setSessionPin(e.target.value)}
                placeholder="Protect manual/sample session"
                className="artha-input text-xs"
              />
            </label>
            <button type="button" onClick={handleApplySessionPin} className="artha-btn-outline text-xs">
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
        <div className="artha-sheet text-center py-14">
          <p className="artha-eyebrow mb-2">NO ACTIVE PORTFOLIO LOADED</p>
          <p className="text-sm text-[var(--ad-graphite)] max-w-md mx-auto mb-5">
            Upload your CAMS/KFintech CAS PDF locally, build a portfolio manually, or load the
            sample 3-fund portfolio above to inspect stock overlap, market-cap distribution, and
            live NAV correlations.
          </p>
          <button type="button" onClick={handleLoadSample} className="artha-btn">
            Load Sample 3-Fund Portfolio
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <div className="artha-sheet">
              <p className="artha-eyebrow">TOTAL MARKET VALUE</p>
              <p className="artha-num text-2xl font-semibold text-[var(--ad-blue)] mt-1">
                {formatInr(totalValue)}
              </p>
              <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {holdings.length} scheme(s) · {investorName ?? 'Session Portfolio'}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow">COST / UNREALIZED GAIN</p>
              <p className="artha-num text-2xl font-semibold mt-1">
                {totalCost > 0 ? formatInrCompact(unrealizedGain) : '—'}
              </p>
              <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                Cost Basis: {totalCost > 0 ? formatInr(totalCost) : 'Not in CAS'}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow">DISCLOSURE COVERAGE</p>
              <p className="artha-num text-2xl font-semibold mt-1">
                {breakdown.mappedCount} / {holdings.length}
              </p>
              <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {totalValue > 0
                  ? `${((breakdown.mappedValue / totalValue) * 100).toFixed(0)}% of value mapped`
                  : '—'}
              </p>
            </div>
            <div className="artha-sheet">
              <p className="artha-eyebrow flex items-center gap-1">
                <span>MAX PAIRWISE OVERLAP</span>
                <MetricTooltip
                  term="Pairwise Overlap"
                  description="Sum of minimum portfolio weights across shared equity holdings between two mutual funds (0% = distinct, >40% = high redundancy)."
                />
              </p>
              <p className="artha-num text-2xl font-semibold mt-1">
                {breakdown.overlapPairs[0] ? formatPct(breakdown.overlapPairs[0].overlapPct, 1) : '—'}
              </p>
              <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                {statementPeriod ?? 'Active tab AES-GCM vault'}
              </p>
            </div>
          </div>

          {/* Analytics Navigation Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5 artha-no-print">
            <div className="flex flex-wrap gap-2" role="tablist">
              {(
                [
                  { id: 'holdings', label: 'Holdings & Plans' },
                  { id: 'overlap', label: 'Stock Overlap' },
                  { id: 'allocation', label: 'Market-Cap & Sectors' },
                  { id: 'debt', label: 'Debt & Credit Quality' },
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
                  className={`artha-chip text-xs ${activeTab === tab.id ? 'active' : ''}`}
                >
                  {tab.id === 'debt' && <Reicon icon={Bank} size={15} />}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportPortfolioHoldingsCsv(holdings)}
                className="artha-btn-outline text-xs"
              >
                Export Holdings CSV
              </button>
            </div>
          </div>

          {/* TAB 1: Holdings & Plan Hygiene */}
          {activeTab === 'holdings' && (
            <div className="artha-sheet overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--ad-rule)]">
                    <th className="text-left py-2.5 pr-4 artha-eyebrow">Scheme</th>
                    <th className="text-left py-2.5 pr-4 artha-eyebrow">Plan</th>
                    <th className="text-right py-2.5 pr-4 artha-eyebrow">Cost (₹)</th>
                    <th className="text-right py-2.5 pr-4 artha-eyebrow">Value (₹)</th>
                    <th className="text-right py-2.5 pr-4 artha-eyebrow">Weight</th>
                    <th className="text-right py-2.5 artha-eyebrow artha-no-print">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h) => {
                    const weight = totalValue > 0 ? (h.marketValue / totalValue) * 100 : 0;
                    const hasDisclosure = matchHoldingToDisclosure(h, disclosureDocs) !== null;
                    const amcSlug = resolveHoldingAmcSlug(h, manifest);
                    const portalHref = amcSlug ? manifest?.amcStatuses[amcSlug]?.sourceUrl : '';
                    return (
                      <tr key={h.id} className="border-b border-[var(--ad-rule)]/60">
                        <td className="py-3 pr-4">
                          <p className="font-medium text-[var(--ad-ink)]">{h.schemeName}</p>
                          <p className="artha-mono text-[11px] text-[var(--ad-muted)]">
                            {h.schemeCode ? `#${h.schemeCode}` : 'No AMFI code'} · Folio {h.folioNumber}
                            {h.xirrPct !== null ? ` · XIRR ${h.xirrPct}%` : ''}
                          </p>
                          {!hasDisclosure && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 artha-no-print">
                              <span className="artha-mono text-[10px] text-[var(--ad-warning)]">
                                No cached SEBI disclosure
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setManualUploadHoldingId(
                                    manualUploadHoldingId === h.id ? null : h.id,
                                  )
                                }
                                className="text-[11px] text-[var(--ad-blue)] underline min-h-[44px] inline-flex items-center px-1"
                              >
                                Upload AMC File
                              </button>
                              {portalHref && (
                                <a
                                  href={portalHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11px] text-[var(--ad-graphite)] hover:text-[var(--ad-ink)] underline min-h-[44px] inline-flex items-center px-1"
                                >
                                  Open AMC Portal ↗
                                </a>
                              )}
                            </div>
                          )}
                          {manualUploadHoldingId === h.id && (
                            <div className="mt-2 artha-no-print">
                              <label className="artha-btn-outline text-[11px] px-3 min-h-[44px] inline-flex items-center gap-2 cursor-pointer">
                                <input
                                  type="file"
                                  accept=".xlsx,.xls,.csv,.zip,.pdf,application/pdf,application/zip"
                                  onChange={(e) => handleManualDisclosureUpload(e, h)}
                                  className="sr-only"
                                />
                                <span>Select .xlsx / .xls / .csv / .zip / .pdf</span>
                              </label>
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`artha-pill text-[10px] ${
                              h.planType === 'Regular'
                                ? 'bg-[var(--ad-critical-soft)] text-[var(--ad-critical)] border-[var(--ad-critical)]/25'
                                : ''
                            }`}
                          >
                            {h.planType}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-right artha-num">
                          {h.costValue > 0 ? formatInr(h.costValue) : '—'}
                        </td>
                        <td className="py-3 pr-4 text-right artha-num font-medium">
                          {formatInr(h.marketValue)}
                        </td>
                        <td className="py-3 pr-4 text-right artha-num">{weight.toFixed(1)}%</td>
                        <td className="py-3 text-right artha-no-print">
                          <div className="inline-flex items-center gap-1">
                            {h.schemeCode && (
                              <Link
                                href={buildToolUrl('/quant-lab/rolling-returns', {
                                  schemeCode: h.schemeCode,
                                  schemeName: h.schemeName,
                                  planType: h.planType,
                                  optionType: 'Growth',
                                })}
                                className="artha-btn-outline text-[11px] px-2.5"
                              >
                                Quant
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveHolding(h.id)}
                              className="artha-circ text-[var(--ad-muted)] hover:text-[var(--ad-critical)]"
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
                <div className="artha-sheet text-sm text-[var(--ad-graphite)]">
                  Map at least 2 equity schemes with SEBI monthly disclosures (or upload AMC{' '}
                  <code>.xlsx</code> / <code>.xls</code> / <code>.csv</code> / <code>.zip</code> /{' '}
                  <code>.pdf</code> files in the Holdings tab) to compute stock-level overlap. You can also use{' '}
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
                  <div className="artha-sheet overflow-x-auto">
                    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                      <div>
                        <p className="artha-eyebrow">PAIRWISE EQUITY INTERSECTION</p>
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
                          <th className="text-left py-2 pr-4 artha-eyebrow">Scheme A</th>
                          <th className="text-left py-2 pr-4 artha-eyebrow">Scheme B</th>
                          <th className="text-right py-2 pr-4 artha-eyebrow">Common Stocks</th>
                          <th className="text-right py-2 pr-4 artha-eyebrow">Overlap %</th>
                          <th className="text-right py-2 artha-eyebrow artha-no-print">Inspect</th>
                        </tr>
                      </thead>
                      <tbody>
                        {breakdown.overlapPairs.map((pair, idx) => (
                          <tr key={`${pair.schemeCodeA}-${pair.schemeCodeB}`} className="border-b border-[var(--ad-rule)]/60">
                            <td className="py-2.5 pr-4 text-xs">{pair.schemeNameA}</td>
                            <td className="py-2.5 pr-4 text-xs">{pair.schemeNameB}</td>
                            <td className="py-2.5 pr-4 text-right artha-num">{pair.commonStockCount}</td>
                            <td
                              className={`py-2.5 pr-4 text-right artha-num font-semibold ${
                                pair.overlapPct >= 35 ? 'text-[var(--ad-warning)]' : 'text-[var(--ad-blue)]'
                              }`}
                            >
                              {formatPct(pair.overlapPct, 1)}
                            </td>
                            <td className="py-2.5 text-right artha-no-print">
                              <button
                                type="button"
                                onClick={() => setSelectedOverlapPairIdx(idx)}
                                className={`artha-chip text-xs ${selectedOverlapPairIdx === idx ? 'active' : ''}`}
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
                    <div className="artha-sheet overflow-x-auto">
                      <p className="artha-eyebrow mb-1">COMMON UNDERLYING STOCKS</p>
                      <h3 className="font-medium text-sm mb-3">
                        {selectedPair.schemeNameA} × {selectedPair.schemeNameB} (
                        {selectedPair.overlapPct.toFixed(1)}% overlap · Disclosures{' '}
                        {formatDateIn(selectedPair.disclosureDateA)} /{' '}
                        {formatDateIn(selectedPair.disclosureDateB)})
                      </h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[var(--ad-rule)]">
                            <th className="text-left py-2 pr-3 artha-eyebrow">Stock / ISIN</th>
                            <th className="text-left py-2 pr-3 artha-eyebrow">Sector</th>
                            <th className="text-right py-2 pr-3 artha-eyebrow">Fund A %</th>
                            <th className="text-right py-2 pr-3 artha-eyebrow">Fund B %</th>
                            <th className="text-right py-2 artha-eyebrow">Min Overlap %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedPair.commonStocks.map((st) => (
                            <tr key={st.isin} className="border-b border-[var(--ad-rule)]/50">
                              <td className="py-2 pr-3">
                                <span className="font-medium">{st.instrumentName}</span>{' '}
                                <span className="artha-mono text-[10px] text-[var(--ad-muted)]">
                                  {st.isin}
                                </span>
                              </td>
                              <td className="py-2 pr-3 text-[var(--ad-graphite)]">{st.sector}</td>
                              <td className="py-2 pr-3 text-right artha-num">{st.weightA.toFixed(2)}%</td>
                              <td className="py-2 pr-3 text-right artha-num">{st.weightB.toFixed(2)}%</td>
                              <td className="py-2 text-right artha-num font-semibold text-[var(--ad-blue)]">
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
            <div className="space-y-6">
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

              {breakdown.debtXRay.debtSleeveValue > 0 && (
                <div className="artha-sheet flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="artha-eyebrow flex items-center gap-1.5">
                      <Reicon icon={Bank} size={14} />
                      <span>FIXED-INCOME &amp; MONEY-MARKET SLEEVE</span>
                    </p>
                    <p className="text-sm font-medium mt-1">
                      {formatInr(breakdown.debtXRay.debtSleeveValue)} (
                      {breakdown.debtXRay.debtSleevePctOfPortfolio.toFixed(1)}% of mapped portfolio)
                    </p>
                    <p className="artha-mono text-xs text-[var(--ad-graphite)] mt-0.5">
                      High-Grade (Sov/AAA/A1+/Cash): {breakdown.debtXRay.highGradePctOfDebt.toFixed(1)}% · AA+:{' '}
                      {breakdown.debtXRay.aaPlusPctOfDebt.toFixed(1)}% · CP/CD/TREPS:{' '}
                      {breakdown.debtXRay.cpWeightPctOfDebt.toFixed(1)}% /{' '}
                      {breakdown.debtXRay.cdWeightPctOfDebt.toFixed(1)}% /{' '}
                      {breakdown.debtXRay.trepsCashWeightPctOfDebt.toFixed(1)}%
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('debt')}
                    className="artha-btn-outline text-xs shrink-0"
                  >
                    <Reicon icon={Bank} size={14} />
                    Inspect Debt &amp; Credit Quality
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: Debt & Credit Quality X-Ray */}
          {activeTab === 'debt' && (
            <div className="space-y-6">
              {breakdown.debtXRay.debtSleeveValue <= 0 ? (
                <div className="artha-sheet text-sm text-[var(--ad-graphite)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <p className="artha-eyebrow flex items-center gap-1.5 mb-1">
                      <Reicon icon={Bank} size={14} />
                      <span>DEBT &amp; CREDIT QUALITY X-RAY</span>
                    </p>
                    <p>
                      No fixed-income, sovereign, or money-market holdings are mapped in the current
                      disclosures. Add a Debt, Liquid, or Hybrid scheme or upload an AMC disclosure
                      file in Holdings &amp; Plans to inspect Sovereign, AAA, AA+, and CP/CD/TREPS
                      concentrations.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('holdings')}
                    className="artha-btn-outline text-xs shrink-0"
                  >
                    Back to Holdings &amp; Plans
                  </button>
                </div>
              ) : (
                <>
                  {/* 4-Card Fixed-Income Summary Strip */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="artha-sheet">
                      <p className="artha-eyebrow">DEBT &amp; CASH SLEEVE</p>
                      <p className="artha-num text-2xl font-semibold text-[var(--ad-blue)] mt-1">
                        {formatInr(breakdown.debtXRay.debtSleeveValue)}
                      </p>
                      <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                        {breakdown.debtXRay.debtSleevePctOfPortfolio.toFixed(1)}% of mapped ·{' '}
                        {breakdown.debtXRay.mappedDebtFundCount} fund(s)
                      </p>
                    </div>
                    <div className="artha-sheet">
                      <p className="artha-eyebrow">SOVEREIGN + AAA + A1+ + CASH</p>
                      <p className="artha-num text-2xl font-semibold text-[var(--ad-positive)] mt-1">
                        {breakdown.debtXRay.highGradePctOfDebt.toFixed(1)}%
                      </p>
                      <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                        Sovereign G-Sec/SDL/T-Bill: {breakdown.debtXRay.sovereignWeightPctOfDebt.toFixed(1)}%
                      </p>
                    </div>
                    <div className="artha-sheet">
                      <p className="artha-eyebrow">AA+ / SUB-AA+ &amp; UNRATED</p>
                      <p
                        className={`artha-num text-2xl font-semibold mt-1 ${
                          breakdown.debtXRay.belowAaPlusPctOfDebt >= 20
                            ? 'text-[var(--ad-warning)]'
                            : 'text-[var(--ad-ink)]'
                        }`}
                      >
                        {breakdown.debtXRay.aaPlusPctOfDebt.toFixed(1)}% AA+
                      </p>
                      <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                        AA &amp; Below / Unrated: {breakdown.debtXRay.belowAaPlusPctOfDebt.toFixed(1)}%
                      </p>
                    </div>
                    <div className="artha-sheet">
                      <p className="artha-eyebrow">CP / CD / TREPS CONCENTRATION</p>
                      <p className="artha-num text-lg font-semibold mt-1">
                        CP {breakdown.debtXRay.cpWeightPctOfDebt.toFixed(1)}% · CD{' '}
                        {breakdown.debtXRay.cdWeightPctOfDebt.toFixed(1)}%
                      </p>
                      <p className="artha-mono text-[11px] text-[var(--ad-muted)] mt-1">
                        TREPS / Repo / Cash: {breakdown.debtXRay.trepsCashWeightPctOfDebt.toFixed(1)}%
                      </p>
                    </div>
                  </div>

                  {/* 2-Column Charts: Credit Quality Tiers & Instrument Concentration */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <BlueprintChartFrame
                      title="Credit Quality Tiers (% of Debt Sleeve)"
                      chartType="bar"
                      yAxisFormat="pct"
                      csvFilename="arthadvisor-debt-credit-quality.csv"
                      data={breakdown.debtXRay.creditQualitySplit.map((c) => ({
                        label: c.tier,
                        debtPct: c.weightPctOfDebt,
                        portfolioPct: c.weightPctOfPortfolio,
                      }))}
                      series={[
                        { key: 'debtPct', name: '% of Debt Sleeve', color: 'var(--ad-blue)' },
                        { key: 'portfolioPct', name: '% of Portfolio', color: 'var(--ad-positive)' },
                      ]}
                    />
                    <BlueprintChartFrame
                      title="Debt Instrument Concentration (% of Debt Sleeve)"
                      chartType="bar"
                      yAxisFormat="pct"
                      csvFilename="arthadvisor-debt-instruments.csv"
                      data={breakdown.debtXRay.instrumentSplit.map((i) => ({
                        label: i.instrumentType,
                        debtPct: i.weightPctOfDebt,
                      }))}
                      series={[{ key: 'debtPct', name: '% of Debt Sleeve', color: 'var(--ad-ink)' }]}
                    />
                  </div>

                  {/* Top Fixed-Income & Money-Market Instruments Table */}
                  <div className="artha-sheet">
                    <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
                      <div>
                        <p className="artha-eyebrow flex items-center gap-1.5">
                          <Reicon icon={Bank} size={14} />
                          <span>UNDERLYING FIXED-INCOME EXPOSURES</span>
                        </p>
                        <h2 className="font-medium text-base">
                          Top Fixed-Income &amp; Money-Market Instruments
                        </h2>
                      </div>
                      <CsvExportButton
                        filename="arthadvisor-debt-holdings.csv"
                        rows={breakdown.debtXRay.topDebtHoldings.map((d) => ({
                          isin: d.isin,
                          instrumentName: d.instrumentName,
                          instrumentType: d.instrumentType,
                          creditTier: d.creditTier,
                          rawRating: d.rawRating,
                          fundCount: d.fundCount,
                          debtWeightPct: d.debtWeightPct,
                          portfolioWeightPct: d.portfolioWeightPct,
                          exposureInr: d.exposureInr,
                        }))}
                      />
                    </div>
                    <div className="artha-table-scroll">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b border-[var(--ad-rule)]">
                            <th className="text-left py-2 pr-3 artha-eyebrow">Instrument / ISIN</th>
                            <th className="text-left py-2 pr-3 artha-eyebrow">Type</th>
                            <th className="text-left py-2 pr-3 artha-eyebrow">Rating Tier</th>
                            <th className="text-left py-2 pr-3 artha-eyebrow">Raw Rating</th>
                            <th className="text-right py-2 pr-3 artha-eyebrow">Funds</th>
                            <th className="text-right py-2 pr-3 artha-eyebrow">Debt %</th>
                            <th className="text-right py-2 pr-3 artha-eyebrow">Portfolio %</th>
                            <th className="text-right py-2 artha-eyebrow">Exposure (₹)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {breakdown.debtXRay.topDebtHoldings.slice(0, 30).map((item) => {
                            const tierBadgeClass =
                              item.creditTier === 'AA & Below / Unrated'
                                ? 'bg-[var(--ad-warning-soft)] text-[var(--ad-warning)] border-[var(--ad-warning)]/25'
                                : item.creditTier === 'AA+' ||
                                    item.creditTier === 'CDMDF / Debt FoF Units'
                                  ? ''
                                  : 'bg-[var(--ad-positive-soft)] text-[var(--ad-positive)] border-[var(--ad-positive)]/25';
                            return (
                              <tr
                                key={`${item.isin}-${item.instrumentName}`}
                                className="border-b border-[var(--ad-rule)]/50"
                              >
                                <td className="py-2 pr-3">
                                  <span className="font-medium text-[var(--ad-ink)]">
                                    {item.instrumentName}
                                  </span>{' '}
                                  <span className="artha-mono text-[10px] text-[var(--ad-muted)]">
                                    {item.isin}
                                  </span>
                                </td>
                                <td className="py-2 pr-3 text-[var(--ad-graphite)]">
                                  {item.instrumentType}
                                </td>
                                <td className="py-2 pr-3">
                                  <span className={`artha-pill text-[10px] ${tierBadgeClass}`}>
                                    {item.creditTier}
                                  </span>
                                </td>
                                <td className="py-2 pr-3 artha-mono text-[var(--ad-graphite)]">
                                  {item.rawRating}
                                </td>
                                <td className="py-2 pr-3 text-right artha-num">{item.fundCount}</td>
                                <td className="py-2 pr-3 text-right artha-num font-semibold text-[var(--ad-blue)]">
                                  {item.debtWeightPct.toFixed(2)}%
                                </td>
                                <td className="py-2 pr-3 text-right artha-num">
                                  {item.portfolioWeightPct.toFixed(2)}%
                                </td>
                                <td className="py-2 text-right artha-num font-medium">
                                  {formatInr(item.exposureInr)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 4: Live 100% AMFI NAV Return Correlation Matrix */}
          {activeTab === 'correlation' && (
            <div className="artha-sheet">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <p className="artha-eyebrow">100% LIVE AMFI COVERAGE</p>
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
                  className="artha-btn text-xs"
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
                  <p className="artha-mono text-[11px] text-[var(--ad-muted)] mb-3">
                    OVERLAPPING TRADING DAYS (MIN PAIR): {correlation.overlappingDays}
                  </p>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ad-rule)]">
                        <th className="text-left py-2 pr-3 artha-eyebrow">Fund</th>
                        {correlation.schemeNames.map((n, i) => (
                          <th key={i} className="text-right py-2 px-2 artha-eyebrow max-w-[140px] truncate">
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
                              className={`py-2 px-2 text-right artha-mono ${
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
                  <div key={f.id} className="artha-sheet flex items-start gap-4">
                    <div className={`p-2 rounded-lg border shrink-0 ${badgeClass}`}>
                      <Reicon icon={Icon} size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className={`artha-pill text-[10px] ${badgeClass}`}>{f.severity}</span>
                        <span className="artha-mono text-[11px] text-[var(--ad-muted)]">{f.code}</span>
                        {f.metricLabel && (
                          <span className="artha-mono text-xs font-medium text-[var(--ad-blue)] ml-auto">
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
          <section className="artha-print-only artha-print-break mt-8 pt-6 border-t border-[var(--ad-rule)] space-y-6">
            <div>
              <p className="artha-eyebrow">Full Architectural Dossier · All Analytics</p>
              <h2 className="text-lg font-medium mt-1">Portfolio X-Ray Complete Report</h2>
              <p className="text-xs text-[var(--ad-graphite)] mt-0.5">
                {holdings.length} schemes · Total Valuation {formatInr(totalValue)} · Net Return {totalCost > 0 ? `${(((totalValue - totalCost) / totalCost) * 100).toFixed(2)}%` : '—'}
              </p>
            </div>

            {breakdown.debtXRay.debtSleeveValue > 0 && (
              <div>
                <h3 className="text-sm font-medium mb-2">
                  Debt &amp; Credit-Quality Summary ({formatInr(breakdown.debtXRay.debtSleeveValue)} ·{' '}
                  {breakdown.debtXRay.debtSleevePctOfPortfolio.toFixed(1)}% of mapped portfolio)
                </h3>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[var(--ad-rule)]">
                      <th className="text-left py-1.5 pr-3 artha-eyebrow">Credit Tier</th>
                      <th className="text-right py-1.5 pr-3 artha-eyebrow">% of Debt Sleeve</th>
                      <th className="text-right py-1.5 pr-3 artha-eyebrow">% of Portfolio</th>
                      <th className="text-right py-1.5 artha-eyebrow">Exposure (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.debtXRay.creditQualitySplit.map((row) => (
                      <tr key={row.tier} className="border-b border-[var(--ad-rule)]/50">
                        <td className="py-1.5 pr-3 font-medium">{row.tier}</td>
                        <td className="py-1.5 pr-3 text-right artha-num">
                          {row.weightPctOfDebt.toFixed(2)}%
                        </td>
                        <td className="py-1.5 pr-3 text-right artha-num">
                          {row.weightPctOfPortfolio.toFixed(2)}%
                        </td>
                        <td className="py-1.5 text-right artha-num">
                          {formatInr(row.valueInr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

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
