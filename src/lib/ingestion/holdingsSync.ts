import fs from 'node:fs/promises';
import path from 'node:path';
import {
  AMC_DISCLOSURE_ADAPTERS,
  resolveSifAmcSlug,
} from '@/lib/ingestion/adapters';
import { BUNDLED_BASELINE_HOLDINGS } from '@/lib/ingestion/baselineHoldings';
import {
  ADVISORKHOJ_LABEL_BY_SLUG,
  discoverAssetsFromHtml,
  discoverViaAdvisorKhoj,
  discoverViaJsonApi,
  discoverWithPlaywrightBrowser,
  FETCH_HEADERS,
  type BrowserHtmlFetcher,
  type DiscoveredDisclosureAsset,
} from '@/lib/ingestion/disclosureCrawler';
import { extractDisclosuresFromAnyPayload } from '@/lib/ingestion/disclosureFileExtractor';
import { shouldAcceptDisclosureUpdate } from '@/lib/ingestion/holdingsVerifier';
import {
  matchExtractedTitleToAmfiScheme,
  type AmfiSchemeCandidate,
} from '@/lib/ingestion/schemeMatcher';
import { amcNameToSlug, parseAmfiNavAllToCategories } from '@/lib/mf/amfiParser';
import { parseSifNavText } from '@/lib/mf/catalog';
import type {
  AmcSyncStatus,
  FundHoldingsDocument,
  HoldingsManifest,
} from '@/types/holdings';

export interface SyncHoldingsSummary {
  syncedAt: string;
  dryRun: boolean;
  amcCount: number;
  schemeCount: number;
  amfiSchemesDiscovered: number;
  statusCounts: Record<string, number>;
  tieredCoverage: {
    tier1a: number;
    tier1b: number;
    tier2: number;
    baseline: number;
    manual: number;
  };
}

export interface SyncHoldingsOptions {
  dryRun?: boolean;
  force?: boolean;
  useBrowser?: boolean;
  browserFetcher?: BrowserHtmlFetcher;
  amcFilter?: string[];
  concurrency?: number;
  dataDir?: string;
  onProgress?: (msg: string) => void;
}

interface DiscoveredAmcInfo {
  amcName: string;
  hasLiveAmfi: boolean;
  schemes: Array<{
    schemeCode: number;
    schemeName: string;
    category: string;
    isinGrowth: string | null;
  }>;
}

const KNOWN_AMFI_FALLBACK_AMCS: readonly string[] = [
  '360 ONE Mutual Fund',
  'Abakkus Mutual Fund',
  'Aditya Birla Sun Life Mutual Fund',
  'AlphaGrep Mutual Fund',
  'Angel One Mutual Fund',
  'ASK Mutual Fund',
  'Axis Mutual Fund',
  'Bajaj Finserv Mutual Fund',
  'Bandhan Mutual Fund',
  'Bank of India Mutual Fund',
  'Baroda BNP Paribas Mutual Fund',
  'Canara Robeco Mutual Fund',
  'Capitalmind Mutual Fund',
  'Carnelian Mutual Fund',
  'Choice Mutual Fund',
  'DSP Mutual Fund',
  'Edelweiss Mutual Fund',
  'Franklin Templeton Mutual Fund',
  'Groww Mutual Fund',
  'HDFC Mutual Fund',
  'Helios Mutual Fund',
  'HSBC Mutual Fund',
  'ICICI Prudential Mutual Fund',
  'IL&FS Mutual Fund (IDF)',
  'Invesco Mutual Fund',
  'ITI Mutual Fund',
  'Jio BlackRock Mutual Fund',
  'JM Financial Mutual Fund',
  'Kotak Mahindra Mutual Fund',
  'Lakshya Mutual Fund',
  'LIC Mutual Fund',
  'Mahindra Manulife Mutual Fund',
  'Mirae Asset Mutual Fund',
  'Monarch Mutual Fund',
  'Motilal Oswal Mutual Fund',
  'Navi Mutual Fund',
  'Nippon India Mutual Fund',
  'NJ Mutual Fund',
  'Old Bridge Mutual Fund',
  'PGIM India Mutual Fund',
  'PPFAS Mutual Fund',
  'quant Mutual Fund',
  'Quantum Mutual Fund',
  'Samco Mutual Fund',
  'SBI Mutual Fund',
  'Shriram Mutual Fund',
  'Sundaram Mutual Fund',
  'Tata Mutual Fund',
  'Taurus Mutual Fund',
  'The Wealth Company Mutual Fund',
  'Trust Mutual Fund',
  'Unifi Mutual Fund',
  'Union Mutual Fund',
  'UTI Mutual Fund',
  'WhiteOak Capital Mutual Fund',
  'Zerodha CASE Mutual Fund',
];

const DEBT_LIQUID_FMP_RE =
  /\b(debt|liquid|money\s*market|overnight|ultra\s*short|short\s*duration|medium\s*duration|long\s*duration|low\s*duration|dynamic\s*bond|corporate\s*bond|credit\s*risk|banking\s*(?:&|and)\s*psu|floater|gilt|fmp|fixed\s*maturity|target\s*maturity)\b/i;

const SIX_MONTHS_MS = 180 * 24 * 60 * 60 * 1000;

async function discoverAmcsFromAmfi(): Promise<Map<string, DiscoveredAmcInfo>> {
  const bySlug = new Map<string, DiscoveredAmcInfo>();

  const [navRes, sifRes] = await Promise.allSettled([
    fetch('https://portal.amfiindia.com/spages/NAVAll.txt', {
      signal: AbortSignal.timeout(20000),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch('https://portal.amfiindia.com/spages/SIF_NAVAll.txt', {
      signal: AbortSignal.timeout(15000),
    }).then((r) => (r.ok ? r.text() : '')),
  ]);

  if (navRes.status === 'fulfilled' && navRes.value) {
    const parsed = parseAmfiNavAllToCategories(navRes.value);
    for (const rows of Object.values(parsed.schemesByCategory)) {
      for (const s of rows) {
        const slug = amcNameToSlug(s.amcName);
        if (!slug) continue;
        if (!bySlug.has(slug)) {
          bySlug.set(slug, { amcName: s.amcName, hasLiveAmfi: true, schemes: [] });
        }
        bySlug.get(slug)!.schemes.push({
          schemeCode: s.schemeCode,
          schemeName: s.schemeName,
          category: s.category,
          isinGrowth: s.isinGrowth,
        });
      }
    }
  }

  // Merge active SIF schemes into their parent AMC house so all 56 AMFI houses cover MF + SIF
  if (sifRes.status === 'fulfilled' && sifRes.value && bySlug.size >= 30) {
    const sifRows = parseSifNavText(sifRes.value);
    for (const sif of sifRows) {
      const parentSlug = resolveSifAmcSlug(sif.amcName);
      if (!parentSlug || !bySlug.has(parentSlug)) continue;
      bySlug.get(parentSlug)!.schemes.push({
        schemeCode: sif.schemeCode,
        schemeName: sif.schemeName,
        category: sif.category,
        isinGrowth: sif.isinGrowth,
      });
    }
  }

  if (bySlug.size >= 30) {
    return bySlug;
  }

  // Offline / upstream-unavailable fallback: seed exact 56 known AMFI AMCs
  for (const amcName of KNOWN_AMFI_FALLBACK_AMCS) {
    const slug = amcNameToSlug(amcName);
    if (!bySlug.has(slug)) {
      bySlug.set(slug, { amcName, hasLiveAmfi: false, schemes: [] });
    }
  }
  return bySlug;
}

async function readExistingAmcSchemes(
  dataDir: string,
  amcId: string,
): Promise<FundHoldingsDocument[]> {
  try {
    const raw = await fs.readFile(path.join(dataDir, `${amcId}.json`), 'utf-8');
    const parsed = JSON.parse(raw) as
      | { schemes?: FundHoldingsDocument[] }
      | FundHoldingsDocument;
    if ('schemes' in parsed && Array.isArray(parsed.schemes)) {
      return parsed.schemes.filter((s) => Array.isArray(s.holdings) && s.holdings.length > 0);
    }
    if ('schemeCode' in parsed && Array.isArray(parsed.holdings) && parsed.holdings.length > 0) {
      return [parsed];
    }
  } catch {
    // Not on disk yet
  }
  return [];
}

/**
 * Checks whether an FMP / Fixed-Maturity debt scheme name mentions an already-expired maturity date.
 */
function hasExpiredMaturityInName(schemeName: string, now: Date): boolean {
  if (!/\b(fmp|fixed\s*maturity|series|maturity)\b/i.test(schemeName)) return false;
  const m =
    /\b(?:mat(?:urity)?\s*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s]*(20\d{2})\b/i.exec(
      schemeName,
    );
  if (!m) return false;
  const months: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const monthIdx = months[m[1].toLowerCase().slice(0, 3)];
  const year = Number.parseInt(m[2], 10);
  if (!Number.isFinite(monthIdx) || !Number.isFinite(year)) return false;
  const expiryEnd = new Date(Date.UTC(year, monthIdx + 1, 0));
  return now.getTime() > expiryEnd.getTime();
}

/**
 * Removes expired / matured / delisted Debt, Liquid & FMP portfolios whose snapshot is older than
 * 6 months (`> 180` days) when newer verified data exists for that AMC, while ALWAYS retaining
 * active funds and latest snapshots when no newer replacement data exists.
 */
export function pruneExpiredDebtHoldings(
  schemes: FundHoldingsDocument[],
  amfiActiveSchemes: Array<Pick<AmfiSchemeCandidate, 'schemeCode'>>,
  options: {
    now?: Date;
    hasLiveAmfi?: boolean;
    amcHasNewerData?: boolean;
  } = {},
): FundHoldingsDocument[] {
  const {
    now = new Date(),
    hasLiveAmfi = amfiActiveSchemes.length > 0,
    amcHasNewerData = false,
  } = options;

  const activeSet = new Set(amfiActiveSchemes.map((s) => s.schemeCode));
  const latestAmcDate = schemes
    .map((s) => s.disclosureDate)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
    .at(-1);

  return schemes.filter((doc) => {
    const isDebtOrFmp =
      DEBT_LIQUID_FMP_RE.test(doc.category) || DEBT_LIQUID_FMP_RE.test(doc.schemeName);
    if (!isDebtOrFmp) return true;

    const docTime = Date.parse(`${doc.disclosureDate}T00:00:00Z`);
    const isOlderThan6Months =
      Number.isFinite(docTime) && now.getTime() - docTime > SIX_MONTHS_MS;
    if (!isOlderThan6Months) return true;

    const isDelisted = hasLiveAmfi && !activeSet.has(doc.schemeCode);
    const isMaturedByName = hasExpiredMaturityInName(doc.schemeName, now);
    const hasNewerReplacementInAmc =
      amcHasNewerData || Boolean(latestAmcDate && latestAmcDate > doc.disclosureDate);

    // Delete only when expired/delisted/matured AND older than 6 months AND newer data exists
    if ((isDelisted || isMaturedByName) && hasNewerReplacementInAmc) {
      return false;
    }

    return true;
  });
}

async function fetchAssetBytes(url: string): Promise<Uint8Array | null> {
  const isZip = /\.zip(?:[?#].*)?$/i.test(url);
  const timeoutMs = isZip ? 150_000 : 35_000;
  try {
    const res = await fetch(url, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (ct.includes('text/html') || ct.includes('application/xhtml')) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength < 128) return null;
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  const safeLimit = Math.max(1, Math.min(limit, items.length || 1));
  let idx = 0;
  await Promise.all(
    Array.from({ length: safeLimit }, async () => {
      while (idx < items.length) {
        const cur = items[idx++];
        await worker(cur);
      }
    }),
  );
}

/**
 * Selects which discovered disclosure URLs to download for an AMC:
 * - Consolidated workbooks/ZIPs (where month count has 1–4 links for latest month): download top month links.
 * - Per-scheme sites (HDFC, Zerodha, etc. with many files in the exact same latest month):
 *   download all assets in that latest `YYYY-MM` cohort (up to 140 files), falling back to previous month if all stub/fail.
 */
function groupAssetsByCycle(assets: DiscoveredDisclosureAsset[]): DiscoveredDisclosureAsset[][] {
  if (assets.length === 0) return [];
  const withYm = assets.filter((a) => a.yearMonth !== null);
  if (withYm.length === 0) {
    return [assets.slice(0, 15)];
  }

  const distinctYms = Array.from(new Set(withYm.map((a) => a.yearMonth!)))
    .sort()
    .reverse();

  const cycles = distinctYms.slice(0, 4).map((ym) => {
    const group = assets.filter((a) => a.yearMonth === ym);
    return group.slice(0, 140);
  });

  const undated = assets.filter((a) => a.yearMonth === null);
  if (undated.length > 0) {
    cycles.push(undated.slice(0, 15));
  }
  return cycles;
}

export async function syncHoldings(
  options: SyncHoldingsOptions = {},
): Promise<SyncHoldingsSummary> {
  const {
    dryRun = false,
    force = false,
    useBrowser = false,
    browserFetcher,
    amcFilter,
    concurrency = 4,
    dataDir = path.join(process.cwd(), 'data', 'holdings'),
    onProgress,
  } = options;

  if (!dryRun) {
    await fs.mkdir(dataDir, { recursive: true });
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const currentYear = now.getFullYear();

  const discoveredAmcs = await discoverAmcsFromAmfi();

  // Seed baseline docs grouped by amcId
  const baselineByAmc = new Map<string, FundHoldingsDocument[]>();
  for (const doc of BUNDLED_BASELINE_HOLDINGS) {
    const list = baselineByAmc.get(doc.amcId) ?? [];
    list.push(doc);
    baselineByAmc.set(doc.amcId, list);
    if (!discoveredAmcs.has(doc.amcId)) {
      discoveredAmcs.set(doc.amcId, {
        amcName: doc.amcName,
        hasLiveAmfi: false,
        schemes: [
          {
            schemeCode: doc.schemeCode,
            schemeName: doc.schemeName,
            category: doc.category,
            isinGrowth: doc.isinGrowth ?? null,
          },
        ],
      });
    }
  }

  const amcStatuses: Record<string, AmcSyncStatus> = {};
  const schemeIndex: HoldingsManifest['schemeIndex'] = {};
  const statusCounts: Record<string, number> = {};
  const tieredCoverage = { tier1a: 0, tier1b: 0, tier2: 0, baseline: 0, manual: 0 };

  const targetAmcEntries = Array.from(discoveredAmcs.entries()).filter(
    ([slug]) => !amcFilter || amcFilter.length === 0 || amcFilter.includes(slug),
  );

  // Read prior manifest up-front so dryRun / same-date checks skip redundant multi-MB downloads
  let previousManifest: HoldingsManifest | null = null;
  try {
    const rawPrev = await fs.readFile(path.join(dataDir, 'manifest.json'), 'utf-8');
    previousManifest = JSON.parse(rawPrev) as HoldingsManifest;
  } catch {
    // First-time seed
  }

  const processSingleAmc = async ([slug, info]: [string, DiscoveredAmcInfo]): Promise<void> => {
    const adapter = AMC_DISCLOSURE_ADAPTERS[slug];
    const existingSchemes = await readExistingAmcSchemes(dataDir, slug);
    const baselineSchemes = baselineByAmc.get(slug) ?? [];

    const mergedSchemeMap = new Map<number, FundHoldingsDocument>();
    for (const s of existingSchemes) mergedSchemeMap.set(s.schemeCode, s);
    for (const b of baselineSchemes) {
      const current = mergedSchemeMap.get(b.schemeCode);
      if (!current || shouldAcceptDisclosureUpdate(current, b.disclosureDate)) {
        mergedSchemeMap.set(b.schemeCode, b);
      }
    }

    const amfiCandidates: AmfiSchemeCandidate[] = info.schemes.map((s) => ({
      schemeCode: s.schemeCode,
      schemeName: s.schemeName,
      category: s.category,
      isinGrowth: s.isinGrowth,
    }));

    const siblingMappings = new Map<
      number,
      { schemeInfo: AmfiSchemeCandidate; canonicalCode: number }
    >();

    // Track whether any existing on-disk file was already a live sync and its latest valid disclosure date
    const priorLiveDates = existingSchemes
      .filter((s) => !s.sourceLabel.startsWith('Bundled SEBI Monthly Disclosure Baseline'))
      .map((s) => s.disclosureDate)
      .filter((d) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
        const yr = Number.parseInt(d.slice(0, 4), 10);
        return yr >= 2000 && yr <= currentYear;
      })
      .sort();
    const hadPriorSyncedSchemes = priorLiveDates.length > 0;
    const cachedLiveDate = priorLiveDates.at(-1) ?? null;

    let status: AmcSyncStatus['status'] =
      hadPriorSyncedSchemes
        ? 'synced'
        : mergedSchemeMap.size > 0
          ? 'baseline'
          : 'manual_upload_needed';
    let notes =
      hadPriorSyncedSchemes
        ? 'Retained verified cached SEBI monthly disclosures.'
        : mergedSchemeMap.size > 0
          ? 'Verified bundled SEBI monthly disclosure baseline.'
          : adapter?.notes ?? 'Direct AMC feed unavailable; manual disclosure upload supported.';

    let liveTierUsed: 'tier1a' | 'tier1b' | 'tier2' | null = null;
    let blockedByAntiBot = false;
    let liveAcceptedCount = 0;
    let latestLiveAcceptedDate = '';

    // Skip network discovery completely only when both offline & adapter missing
    const shouldCrawl = Boolean(
      adapter?.crawlStrategy !== 'manual_only' &&
        (info.hasLiveAmfi || adapter?.portalUrls.length || ADVISORKHOJ_LABEL_BY_SLUG[slug]),
    );

    if (shouldCrawl) {
      const portalUrls = adapter?.portalUrls ?? [];

      // Downloads, extracts, matches and ingests discovered assets (skips unchanged same-month payloads unless force=true)
      const processAssets = async (discovered: DiscoveredDisclosureAsset[]): Promise<number> => {
        if (!force && hadPriorSyncedSchemes && cachedLiveDate) {
          const newestCandidateDate = discovered
            .map((a) => a.detectedDate)
            .filter((d): d is string => Boolean(d))
            .sort()
            .at(-1);
          if (newestCandidateDate && newestCandidateDate <= cachedLiveDate) {
            return 0;
          }
        }

        let totalFromList = 0;
        const cycles = groupAssetsByCycle(discovered);

        for (const cycleAssets of cycles) {
          let cycleAccepted = 0;
          let consolidatedFound = false;

          const probeAssets = cycleAssets.slice(0, 1);
          const restAssets = cycleAssets.slice(1);

          const ingestAsset = async (asset: DiscoveredDisclosureAsset): Promise<number> => {
            const bytes = await fetchAssetBytes(asset.url);
            if (!bytes) return 0;

            const extracted = await extractDisclosuresFromAnyPayload(bytes, {
              filename: asset.filename,
              fallbackDate: asset.detectedDate,
            });
            if (extracted.length === 0) return 0;

            let acceptedHere = 0;
            for (const cand of extracted) {
              if (!cand.parsed.verification.passed) continue;

              const title = cand.extractedSchemeTitle ?? cand.sheetName;
              const match = matchExtractedTitleToAmfiScheme(title, amfiCandidates, slug);

              const canonicalCode =
                match?.canonicalSchemeCode ??
                (extracted.length === 1 ? amfiCandidates[0]?.schemeCode : undefined);
              if (!canonicalCode) continue;

              const schemeMeta = amfiCandidates.find((s) => s.schemeCode === canonicalCode);
              const existingDoc = mergedSchemeMap.get(canonicalCode);
              const incomingDate =
                cand.detectedDisclosureDate ??
                asset.detectedDate ??
                nowIso.slice(0, 10);

              if (!shouldAcceptDisclosureUpdate(existingDoc ?? null, incomingDate)) {
                continue;
              }

              mergedSchemeMap.set(canonicalCode, {
                schemeCode: canonicalCode,
                isinGrowth: schemeMeta?.isinGrowth ?? match?.isinGrowth ?? null,
                schemeName: schemeMeta?.schemeName ?? match?.schemeName ?? title,
                amcId: slug,
                amcName: info.amcName,
                category: schemeMeta?.category ?? match?.category ?? 'Equity / Other',
                disclosureDate: incomingDate,
                sourceLabel: `Verified AMC Monthly Disclosure (${info.amcName})`,
                lastCheckedAt: nowIso,
                verification: cand.parsed.verification,
                holdings: cand.parsed.holdings,
              });

              if (match) {
                for (const sibCode of match.siblingSchemeCodes) {
                  if (sibCode === canonicalCode) continue;
                  const sibMeta = amfiCandidates.find((s) => s.schemeCode === sibCode);
                  if (sibMeta) {
                    siblingMappings.set(sibCode, {
                      schemeInfo: sibMeta,
                      canonicalCode,
                    });
                  }
                }
              }

              acceptedHere++;
              liveAcceptedCount++;
              if (!latestLiveAcceptedDate || incomingDate > latestLiveAcceptedDate) {
                latestLiveAcceptedDate = incomingDate;
              }
            }

            if (extracted.length >= 10 && acceptedHere >= 5) {
              consolidatedFound = true;
            }
            return acceptedHere;
          };

          for (const firstAsset of probeAssets) {
            cycleAccepted += await ingestAsset(firstAsset);
          }

          if (!consolidatedFound && restAssets.length > 0) {
            const batchTargets =
              cycleAccepted >= 5 && restAssets.length > 6 ? restAssets.slice(0, 3) : restAssets;
            await runWithConcurrency(batchTargets, concurrency, async (asset) => {
              const count = await ingestAsset(asset);
              cycleAccepted += count;
            });
          }

          totalFromList += cycleAccepted;
          if (cycleAccepted > 0) break;
        }
        return totalFromList;
      };

      // Legacy static disclosureUrls support (preserving unit/override compatibility)
      if (adapter?.disclosureUrls?.length) {
        const directAssets: DiscoveredDisclosureAsset[] = adapter.disclosureUrls.map((directUrl) => ({
          url: directUrl,
          filename: directUrl.split('/').pop()?.split('?')[0] ?? 'disclosure.xlsx',
          detectedDate: null,
          yearMonth: null,
          score: 10,
          source: 'html',
        }));
        const acc = await processAssets(directAssets);
        if (acc > 0) liveTierUsed = 'tier1a';
      }

      // Tier 1A (JSON API): Direct structured AMC disclosure API
      if (liveAcceptedCount === 0 && adapter?.crawlStrategy === 'json_api') {
        const jsonRes = await discoverViaJsonApi(slug, {
          preferredKeywords: adapter.preferredKeywords,
        });
        if (jsonRes.blockedByAntiBot) blockedByAntiBot = true;
        if (jsonRes.assets.length > 0) {
          const acc = await processAssets(jsonRes.assets);
          if (acc > 0) liveTierUsed = 'tier1a';
        }
      }

      // Tier 1A: Direct AMC portal HTML / embedded JSON
      if (
        liveAcceptedCount === 0 &&
        portalUrls.length > 0 &&
        adapter?.crawlStrategy !== 'browser_spa' &&
        adapter?.crawlStrategy !== 'json_api'
      ) {
        const tier1aAssets: DiscoveredDisclosureAsset[] = [];
        for (const pUrl of portalUrls) {
          const res = await discoverAssetsFromHtml(pUrl, {
            preferredKeywords: adapter?.preferredKeywords,
          });
          if (res.blockedByAntiBot) blockedByAntiBot = true;
          tier1aAssets.push(...res.assets);
        }
        if (tier1aAssets.length > 0) {
          const acc = await processAssets(tier1aAssets);
          if (acc > 0) liveTierUsed = 'tier1a';
        }
      }

      // Tier 1B: AdvisorKhoj open AMC portfolio index (runs whenever Tier 1A accepted 0 valid portfolios)
      const akLabel = adapter?.advisorkhojSlug?.replace(/-/g, ' ') ?? ADVISORKHOJ_LABEL_BY_SLUG[slug];
      if (liveAcceptedCount === 0 && akLabel) {
        for (const yr of [currentYear, currentYear - 1]) {
          const akAssets = await discoverViaAdvisorKhoj(
            slug,
            yr,
            akLabel,
            adapter?.preferredKeywords,
          );
          if (akAssets.length > 0) {
            const acc = await processAssets(akAssets);
            if (acc > 0) {
              liveTierUsed = 'tier1b';
              break;
            }
          }
        }
      }

      // Tier 2: Playwright headless Chromium when Tier 1A + Tier 1B yielded 0 valid sheets or only stale (< currentYear) sheets
      const currentYearStart = `${currentYear}-01-01`;
      const needsFresherTier2 =
        liveAcceptedCount === 0 ||
        Boolean(latestLiveAcceptedDate && latestLiveAcceptedDate < currentYearStart);
      if (needsFresherTier2 && useBrowser && browserFetcher && portalUrls.length > 0) {
        for (const pUrl of portalUrls) {
          const pwRes = await discoverWithPlaywrightBrowser(pUrl, {
            preferredKeywords: adapter?.preferredKeywords,
            browserFetcher,
          });
          if (pwRes.blockedByAntiBot) blockedByAntiBot = true;
          if (pwRes.assets.length > 0) {
            const acc = await processAssets(pwRes.assets);
            if (acc > 0) {
              liveTierUsed = 'tier2';
              break;
            }
          }
        }
      }
    }

    if (liveAcceptedCount > 0) {
      status = 'synced';
      notes = `Synced ${liveAcceptedCount} live AMC disclosure portfolio(s) via ${liveTierUsed ?? 'portal'}.`;
      if (liveTierUsed === 'tier1a') tieredCoverage.tier1a++;
      else if (liveTierUsed === 'tier1b') tieredCoverage.tier1b++;
      else if (liveTierUsed === 'tier2') tieredCoverage.tier2++;
    } else if (hadPriorSyncedSchemes) {
      status = 'synced';
      tieredCoverage.tier1b++; // Cached live sync preserved monotonically
    } else if (mergedSchemeMap.size > 0) {
      status = 'baseline';
      tieredCoverage.baseline++;
    } else {
      status = 'manual_upload_needed';
      tieredCoverage.manual++;
      if (blockedByAntiBot) {
        notes = 'Upstream AMC portal guarded by WAF/CAPTCHA; open portal & upload disclosure file manually.';
      }
    }

    // Apply Debt / Liquid / FMP 6-month retention pruning for expired schemes when newer data exists
    const finalSchemes = pruneExpiredDebtHoldings(
      Array.from(mergedSchemeMap.values()),
      amfiCandidates,
      {
        now,
        hasLiveAmfi: info.hasLiveAmfi,
        amcHasNewerData: liveAcceptedCount > 0,
      },
    );

    const latestDisclosureDate =
      finalSchemes.length > 0
        ? finalSchemes
            .map((s) => s.disclosureDate)
            .sort()
            .at(-1) ?? null
        : null;

    amcStatuses[slug] = {
      amcId: slug,
      amcName: info.amcName,
      latestDisclosureDate,
      lastCheckedAt: nowIso,
      status,
      schemeCount: Math.max(info.schemes.length, finalSchemes.length),
      sourceUrl: adapter?.sourceUrl ?? '',
      notes,
    };
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;

    const finalByCode = new Map(finalSchemes.map((s) => [s.schemeCode, s]));

    // Index all canonical scheme documents
    for (const schemeDoc of finalSchemes) {
      schemeIndex[String(schemeDoc.schemeCode)] = {
        schemeCode: schemeDoc.schemeCode,
        schemeName: schemeDoc.schemeName,
        amcId: slug,
        amcName: info.amcName,
        isinGrowth: schemeDoc.isinGrowth ?? null,
        disclosureDate: schemeDoc.disclosureDate,
        equityPct: schemeDoc.verification.totalEquityPct,
        holdingCount: schemeDoc.holdings.length,
        verified: schemeDoc.verification.passed,
      };
    }

    // Add lightweight sibling plan/option pointers (Direct IDCW / Regular Growth / Regular IDCW) -> canonical
    for (const [sibCode, { schemeInfo, canonicalCode }] of siblingMappings.entries()) {
      if (schemeIndex[String(sibCode)]) continue;
      const canonicalDoc = finalByCode.get(canonicalCode);
      if (!canonicalDoc) continue;
      schemeIndex[String(sibCode)] = {
        schemeCode: sibCode,
        schemeName: schemeInfo.schemeName,
        amcId: slug,
        amcName: info.amcName,
        isinGrowth: schemeInfo.isinGrowth ?? null,
        disclosureDate: canonicalDoc.disclosureDate,
        equityPct: canonicalDoc.verification.totalEquityPct,
        holdingCount: canonicalDoc.holdings.length,
        verified: canonicalDoc.verification.passed,
        canonicalSchemeCode: canonicalCode,
      };
    }

    if (!dryRun && finalSchemes.length > 0) {
      const amcPayload = {
        amcId: slug,
        amcName: info.amcName,
        disclosureDate: latestDisclosureDate,
        lastCheckedAt: nowIso,
        schemes: finalSchemes,
      };
      await fs.writeFile(
        path.join(dataDir, `${slug}.json`),
        JSON.stringify(amcPayload),
        'utf-8',
      );
    }

    onProgress?.(
      `[amc] ${slug.padEnd(22)} status=${status.padEnd(20)} schemes=${finalSchemes.length} (${notes})`,
    );
  };

  await runWithConcurrency(targetAmcEntries, useBrowser ? 2 : 6, processSingleAmc);

  // Preserve existing sibling pointers and unrelated AMCs when running subset (--amc=) or cached fallback syncs
  if (previousManifest) {
    // Retain sibling pointers for AMCs whose cached canonical schemes remained present
    for (const [codeKey, prevEntry] of Object.entries(previousManifest.schemeIndex)) {
      if (schemeIndex[codeKey]) continue;
      const targetAmcIncluded = amcStatuses[prevEntry.amcId] !== undefined;
      if (!targetAmcIncluded) continue;
      if (prevEntry.canonicalSchemeCode && schemeIndex[String(prevEntry.canonicalSchemeCode)]) {
        schemeIndex[codeKey] = prevEntry;
      }
    }

    // Merge non-filtered AMCs intact when --amc=<filter> subset is provided
    if (amcFilter && amcFilter.length > 0) {
      for (const [amcKey, prevAmcStatus] of Object.entries(previousManifest.amcStatuses)) {
        if (!amcStatuses[amcKey]) amcStatuses[amcKey] = prevAmcStatus;
      }
      for (const [codeKey, prevSchemeEntry] of Object.entries(previousManifest.schemeIndex)) {
        if (!amcFilter.includes(prevSchemeEntry.amcId) && !schemeIndex[codeKey]) {
          schemeIndex[codeKey] = prevSchemeEntry;
        }
      }
    }
  }

  const manifest: HoldingsManifest = {
    version: '2.0.0',
    generatedAt: nowIso,
    lastCheckedAt: nowIso,
    cronScheduleIst: '31 18 * * * UTC (00:01 IST)',
    amcStatuses,
    schemeIndex,
  };

  if (!dryRun) {
    await fs.writeFile(
      path.join(dataDir, 'manifest.json'),
      JSON.stringify(manifest),
      'utf-8',
    );
  }

  const amfiSchemesDiscovered = Object.values(amcStatuses).reduce(
    (sum, s) => sum + s.schemeCount,
    0,
  );

  return {
    syncedAt: nowIso,
    dryRun,
    amcCount: Object.keys(amcStatuses).length,
    schemeCount: Object.keys(schemeIndex).length,
    amfiSchemesDiscovered,
    statusCounts,
    tieredCoverage,
  };
}
