import { AMC_AND_SIF_DIRECTORY, SEARCH_ALIASES } from '@/lib/mf/amcDirectory';
import {
  classifySchemeName,
  parseAmfiNavAllToCategories,
} from '@/lib/mf/amfiParser';
import type { FundSegment, MfSchemeSummary } from '@/types/mf';

export const SIF_CODE_OFFSET = 9_000_000;

export interface IndexedSchemeRecord extends MfSchemeSummary {
  parentSchemeName?: string | null;
  schemeType?: string | null;
  searchBlob: string;
  compactBlob: string;
}

export interface UnifiedCatalogSnapshot {
  schemes: IndexedSchemeRecord[];
  byCode: Map<number, IndexedSchemeRecord>;
  bySifCode: Map<string, IndexedSchemeRecord>;
  amcs: string[];
  categories: string[];
  stats: {
    totalCatalogSchemes: number;
    activeMfSchemes: number;
    activeSifSchemes: number;
    uniqueActiveFunds: number;
    directGrowthCount: number;
    amcCount: number;
  };
  fetchedAt: string;
}

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
let cachedSnapshot: { data: UnifiedCatalogSnapshot; ts: number } | null = null;
let inflightLoad: Promise<UnifiedCatalogSnapshot> | null = null;

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[-–—_/()&.,:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactForSearch(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveLegalAmc(shortOrRawAmc: string, segment: FundSegment): string {
  const norm = shortOrRawAmc.toLowerCase().trim();
  const match = AMC_AND_SIF_DIRECTORY.find(
    (a) =>
      a.segment === segment &&
      (a.shortName.toLowerCase() === norm ||
        a.legalName.toLowerCase() === norm ||
        norm.includes(a.shortName.replace(/\s*(mutual fund|sif)$/i, '').toLowerCase())),
  );
  return match?.legalName ?? shortOrRawAmc;
}

export function sifCodeToNumeric(sifCode: string): number {
  const m = sifCode.trim().match(/^SIF-(\d+)$/i);
  if (!m) return 0;
  return SIF_CODE_OFFSET + Number.parseInt(m[1], 10);
}

export function numericToSifCode(code: number): string | null {
  if (code > SIF_CODE_OFFSET) {
    return `SIF-${code - SIF_CODE_OFFSET}`;
  }
  return null;
}

export function parseSifNavText(text: string): Array<{
  sifCode: string;
  schemeCode: number;
  schemeName: string;
  amcName: string;
  legalAmcName: string;
  category: string;
  isinGrowth: string | null;
  nav: number;
  navDate: string;
  planType: 'Direct' | 'Regular' | 'Unknown';
  optionType: 'Growth' | 'IDCW' | 'Other';
}> {
  const lines = text.split(/\r?\n/);
  const rows: Array<{
    sifCode: string;
    schemeCode: number;
    schemeName: string;
    amcName: string;
    legalAmcName: string;
    category: string;
    isinGrowth: string | null;
    nav: number;
    navDate: string;
    planType: 'Direct' | 'Regular' | 'Unknown';
    optionType: 'Growth' | 'IDCW' | 'Other';
  }> = [];

  let currentAmc = '';
  let currentCategory = 'Specialized Investment Fund';

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('Scheme Code')) continue;
    const catMatch = line.match(/^(Open Ended|Close Ended|Interval)\s+Schemes\s*\((.+)\)$/i);
    if (catMatch) {
      currentCategory = catMatch[2].trim();
      continue;
    }
    if (!line.includes(';') && line.length > 2) {
      currentAmc = line;
      continue;
    }
    const parts = line.split(';');
    if (parts.length < 7) continue;
    const sifCode = parts[0]?.trim() ?? '';
    const numeric = sifCodeToNumeric(sifCode);
    if (!numeric) continue;

    const rawIsin = parts[1]?.trim() ?? '';
    const isinGrowth = rawIsin && rawIsin !== '-' && rawIsin.length >= 10 ? rawIsin : null;
    const baseName = parts[3]?.trim() ?? '';
    const rawPlan = parts[4]?.trim() ?? '';
    const rawOpt = parts[5]?.trim() ?? '';
    const nav = Number.parseFloat(parts[6]?.trim() ?? '');
    const navDate = (parts[7] ?? '').trim() || '—';
    if (!baseName || !Number.isFinite(nav) || nav <= 0) continue;

    const nameParts = [baseName];
    if (rawPlan && !baseName.toLowerCase().includes(rawPlan.toLowerCase())) {
      nameParts.push(rawPlan);
    }
    if (
      rawOpt &&
      !baseName.toLowerCase().includes(rawOpt.toLowerCase()) &&
      !rawPlan.toLowerCase().includes(rawOpt.toLowerCase())
    ) {
      nameParts.push(rawOpt);
    }
    const fullName = nameParts.join(' - ');
    const combinedClass = classifySchemeName(`${fullName} ${rawPlan} ${rawOpt}`);

    rows.push({
      sifCode: sifCode.toUpperCase(),
      schemeCode: numeric,
      schemeName: fullName || baseName,
      amcName: currentAmc || 'SIF Fund House',
      legalAmcName: resolveLegalAmc(currentAmc || 'SIF', 'SIF'),
      category: currentCategory,
      isinGrowth,
      nav,
      navDate,
      planType: combinedClass.planType,
      optionType: combinedClass.optionType,
    });
  }
  return rows;
}

function buildSearchBlobs(item: {
  schemeCode: number;
  sifCode?: string | null;
  schemeName: string;
  amcName?: string;
  legalAmcName?: string;
  category?: string;
  isinGrowth?: string | null;
}): { searchBlob: string; compactBlob: string } {
  const joined = [
    String(item.schemeCode),
    item.sifCode ?? '',
    item.schemeName,
    item.amcName ?? '',
    item.legalAmcName ?? '',
    item.category ?? '',
    item.isinGrowth ?? '',
  ].join(' ');
  return {
    searchBlob: normalizeForSearch(joined),
    compactBlob: compactForSearch(joined),
  };
}

async function fetchCatalogSnapshotFresh(): Promise<UnifiedCatalogSnapshot> {
  const [navAllRes, sifAllRes, masterCsvRes, mfapiListRes] = await Promise.allSettled([
    fetch('https://portal.amfiindia.com/spages/NAVAll.txt', {
      signal: AbortSignal.timeout(20000),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch('https://portal.amfiindia.com/spages/SIF_NAVAll.txt', {
      signal: AbortSignal.timeout(12000),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch('https://portal.amfiindia.com/DownloadSchemeData_Po.aspx?mf=0', {
      signal: AbortSignal.timeout(22000),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch('https://api.mfapi.in/mf', {
      signal: AbortSignal.timeout(20000),
    }).then(async (r) =>
      r.ok
        ? ((await r.json()) as Array<{
            schemeCode: number;
            schemeName: string;
            isinGrowth?: string | null;
          }>)
        : [],
    ),
  ]);

  const byCode = new Map<number, IndexedSchemeRecord>();
  const bySifCode = new Map<string, IndexedSchemeRecord>();
  const parentFundKeys = new Set<string>();

  // 1. Parse DownloadSchemeData_Po.aspx master metadata first (legal AMC names, Launch Date, Min Amt)
  const masterMetaByCode = new Map<
    number,
    {
      legalAmc: string;
      parentSchemeName: string;
      schemeType: string;
      category: string;
      navName: string;
      minInvestment: string;
      launchDate: string;
      isin: string | null;
    }
  >();

  if (masterCsvRes.status === 'fulfilled' && masterCsvRes.value) {
    const csvLines = masterCsvRes.value.split(/\r?\n/);
    for (let i = 1; i < csvLines.length; i++) {
      const line = csvLines[i]?.trim();
      if (!line) continue;
      const cols = parseCsvLine(line);
      if (cols.length < 6) continue;
      const code = Number.parseInt(cols[1] ?? '', 10);
      if (!Number.isFinite(code) || code <= 0) continue;
      const isinRaw = (cols[9] ?? '').trim();
      const firstIsin = isinRaw.match(/INF[A-Z0-9]{9}/i)?.[0] ?? null;
      masterMetaByCode.set(code, {
        legalAmc: cols[0] ?? '',
        parentSchemeName: cols[2] ?? '',
        schemeType: cols[3] ?? 'Open Ended',
        category: cols[4] ?? '',
        navName: cols[5] ?? cols[2] ?? '',
        minInvestment: cols[6] ?? '',
        launchDate: cols[7] ?? '',
        isin: firstIsin,
      });
    }
  }

  // 2. Parse active AMFI NAVAll.txt (14,486+ active scheme rows)
  let activeMfCount = 0;
  let directGrowthCount = 0;
  if (navAllRes.status === 'fulfilled' && navAllRes.value) {
    const parsed = parseAmfiNavAllToCategories(navAllRes.value);
    for (const rows of Object.values(parsed.schemesByCategory)) {
      for (const s of rows) {
        activeMfCount++;
        if (s.planType === 'Direct' && s.optionType === 'Growth') {
          directGrowthCount++;
        }
        const master = masterMetaByCode.get(s.schemeCode);
        const legalAmcName = master?.legalAmc || resolveLegalAmc(s.amcName, 'MF');
        const parentName =
          master?.parentSchemeName ||
          s.schemeName
            .replace(/\s*-\s*(Direct|Regular)\s*Plan.*$/i, '')
            .replace(/\s*-\s*(Growth|IDCW).*$/i, '')
            .trim();
        if (parentName) {
          parentFundKeys.add(`${legalAmcName}::${parentName.toLowerCase()}`);
        }
        const record: IndexedSchemeRecord = {
          schemeCode: s.schemeCode,
          schemeName: s.schemeName,
          planType: s.planType,
          optionType: s.optionType,
          amcName: s.amcName,
          legalAmcName,
          category: s.category || master?.category || 'Uncategorised',
          isinGrowth: s.isinGrowth ?? master?.isin ?? null,
          latestNav: s.nav,
          latestDate: s.navDate,
          segment: 'MF',
          sifCode: null,
          launchDate: master?.launchDate || null,
          minInvestment: master?.minInvestment || null,
          active: true,
          parentSchemeName: parentName,
          schemeType: master?.schemeType || 'Open Ended',
          ...buildSearchBlobs({
            schemeCode: s.schemeCode,
            schemeName: `${s.schemeName} ${parentName}`,
            amcName: s.amcName,
            legalAmcName,
            category: s.category,
            isinGrowth: s.isinGrowth ?? master?.isin,
          }),
        };
        byCode.set(s.schemeCode, record);
      }
    }
  }

  // 3. Parse active AMFI SIF_NAVAll.txt (145+ SIF schemes)
  let activeSifCount = 0;
  if (sifAllRes.status === 'fulfilled' && sifAllRes.value) {
    const sifRows = parseSifNavText(sifAllRes.value);
    for (const s of sifRows) {
      activeSifCount++;
      if (s.planType === 'Direct' && s.optionType === 'Growth') {
        directGrowthCount++;
      }
      const baseName = s.schemeName.replace(/\s*-\s*(Direct|Regular).*$/i, '').trim();
      parentFundKeys.add(`${s.legalAmcName}::${baseName.toLowerCase()}`);
      const record: IndexedSchemeRecord = {
        schemeCode: s.schemeCode,
        schemeName: s.schemeName,
        planType: s.planType,
        optionType: s.optionType,
        amcName: s.amcName,
        legalAmcName: s.legalAmcName,
        category: s.category,
        isinGrowth: s.isinGrowth,
        latestNav: s.nav,
        latestDate: s.navDate,
        segment: 'SIF',
        sifCode: s.sifCode,
        launchDate: null,
        minInvestment: '1000000',
        active: true,
        parentSchemeName: baseName,
        schemeType: 'Open Ended (SIF)',
        ...buildSearchBlobs({
          schemeCode: s.schemeCode,
          sifCode: s.sifCode,
          schemeName: `${s.schemeName} ${s.sifCode} SIF`,
          amcName: s.amcName,
          legalAmcName: s.legalAmcName,
          category: s.category,
          isinGrowth: s.isinGrowth,
        }),
      };
      byCode.set(s.schemeCode, record);
      bySifCode.set(s.sifCode, record);
    }
  }

  // 4. Merge any remaining DownloadSchemeData_Po rows missing NAVAll (e.g., paused/NFO/recent)
  for (const [code, master] of masterMetaByCode.entries()) {
    if (byCode.has(code)) continue;
    const fullName = master.navName || master.parentSchemeName;
    if (!fullName) continue;
    const { planType, optionType } = classifySchemeName(fullName);
    const record: IndexedSchemeRecord = {
      schemeCode: code,
      schemeName: fullName,
      planType,
      optionType,
      amcName: master.legalAmc,
      legalAmcName: master.legalAmc,
      category: master.category || 'Uncategorised',
      isinGrowth: master.isin,
      segment: 'MF',
      sifCode: null,
      launchDate: master.launchDate || null,
      minInvestment: master.minInvestment || null,
      active: true,
      parentSchemeName: master.parentSchemeName,
      schemeType: master.schemeType,
      ...buildSearchBlobs({
        schemeCode: code,
        schemeName: `${fullName} ${master.parentSchemeName}`,
        amcName: master.legalAmc,
        legalAmcName: master.legalAmc,
        category: master.category,
        isinGrowth: master.isin,
      }),
    };
    byCode.set(code, record);
  }

  // 5. Merge remaining historical/legacy schemes from api.mfapi.in/mf (38,083 total)
  if (mfapiListRes.status === 'fulfilled' && Array.isArray(mfapiListRes.value)) {
    for (const item of mfapiListRes.value) {
      const code = Number(item.schemeCode);
      if (!Number.isFinite(code) || code <= 0 || !item.schemeName) continue;
      if (byCode.has(code)) continue;
      const { planType, optionType } = classifySchemeName(item.schemeName);
      const record: IndexedSchemeRecord = {
        schemeCode: code,
        schemeName: item.schemeName,
        planType,
        optionType,
        isinGrowth: item.isinGrowth ?? null,
        segment: 'MF',
        sifCode: null,
        active: false,
        ...buildSearchBlobs({
          schemeCode: code,
          schemeName: item.schemeName,
          isinGrowth: item.isinGrowth ?? null,
        }),
      };
      byCode.set(code, record);
    }
  }

  const schemes = Array.from(byCode.values());
  const amcSet = new Set<string>();
  const catSet = new Set<string>();
  for (const s of schemes) {
    if (s.legalAmcName) amcSet.add(s.legalAmcName);
    else if (s.amcName) amcSet.add(s.amcName);
    if (s.category) catSet.add(s.category);
  }

  return {
    schemes,
    byCode,
    bySifCode,
    amcs: Array.from(amcSet).sort((a, b) => a.localeCompare(b)),
    categories: Array.from(catSet).sort((a, b) => a.localeCompare(b)),
    stats: {
      totalCatalogSchemes: schemes.length,
      activeMfSchemes: activeMfCount,
      activeSifSchemes: activeSifCount,
      uniqueActiveFunds: parentFundKeys.size,
      directGrowthCount,
      amcCount: AMC_AND_SIF_DIRECTORY.length,
    },
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Returns the cached or freshly fetched unified Indian Mutual Fund & SIF catalog.
 * Merges AMFI `NAVAll.txt`, `SIF_NAVAll.txt`, `DownloadSchemeData_Po.aspx`, and
 * `api.mfapi.in/mf` with a 6-hour in-memory TTL and concurrent-fetch coalescing.
 *
 * @param forceRefresh - Bypass the 6-hour snapshot cache and reload upstream datasets.
 * @returns Snapshot containing indexed schemes, lookup maps (`byCode`, `bySifCode`),
 * sorted AMC/category facets, and universe coverage statistics.
 */
export async function getUnifiedCatalog(forceRefresh = false): Promise<UnifiedCatalogSnapshot> {
  if (!forceRefresh && cachedSnapshot && Date.now() - cachedSnapshot.ts < CATALOG_TTL_MS) {
    return cachedSnapshot.data;
  }
  if (!inflightLoad || forceRefresh) {
    inflightLoad = fetchCatalogSnapshotFresh()
      .then((data) => {
        if (data.schemes.length > 0) {
          cachedSnapshot = { data, ts: Date.now() };
        }
        return data;
      })
      .finally(() => {
        inflightLoad = null;
      });
  }
  return inflightLoad;
}

function expandTokenVariants(token: string): string[] {
  const aliases = SEARCH_ALIASES[token];
  if (!aliases) return [token];
  return [token, ...aliases];
}

/**
 * Queries and relevance-ranks schemes from a {@link UnifiedCatalogSnapshot} using
 * normalized token aliases, compact ISIN/code matching, and plan/option/AMC/category facets.
 *
 * @param snapshot - Unified catalog snapshot returned by {@link getUnifiedCatalog}.
 * @param options - Search query string, facet filters, `activeOnly` flag, and max `limit` (1–600).
 * @returns Ranked array of matching {@link MfSchemeSummary} records.
 */
export function searchUnifiedCatalog(
  snapshot: UnifiedCatalogSnapshot,
  options: {
    q?: string;
    plan?: string;
    option?: string;
    amc?: string;
    category?: string;
    segment?: string;
    activeOnly?: boolean;
    limit?: number;
  },
): MfSchemeSummary[] {
  const qRaw = (options.q ?? '').trim();
  const qNorm = normalizeForSearch(qRaw);
  const qCompact = compactForSearch(qRaw);
  const tokens = qNorm.split(' ').filter(Boolean);

  const planFilter = (options.plan ?? 'all').toLowerCase();
  const optionFilter = (options.option ?? 'all').toLowerCase();
  const amcFilter = (options.amc ?? 'all').toLowerCase().trim();
  const categoryFilter = (options.category ?? 'all').toLowerCase().trim();
  const segmentFilter = (options.segment ?? 'all').toLowerCase().trim();
  const activeOnly = Boolean(options.activeOnly);
  const limit = Math.min(Math.max(options.limit ?? 60, 1), 600);

  const scored: Array<{ score: number; scheme: IndexedSchemeRecord }> = [];

  for (const s of snapshot.schemes) {
    if (activeOnly && s.active === false) continue;
    if (planFilter !== 'all' && s.planType.toLowerCase() !== planFilter) continue;
    if (optionFilter !== 'all' && s.optionType.toLowerCase() !== optionFilter) continue;
    if (segmentFilter !== 'all' && (s.segment ?? 'MF').toLowerCase() !== segmentFilter) continue;
    if (categoryFilter !== 'all' && (s.category ?? '').toLowerCase() !== categoryFilter) continue;
    if (amcFilter !== 'all') {
      const amcCombined = `${s.amcName ?? ''} ${s.legalAmcName ?? ''}`.toLowerCase();
      if (!amcCombined.includes(amcFilter)) continue;
    }

    let score = 0;
    if (tokens.length > 0) {
      let matched = true;
      for (const tok of tokens) {
        const variants = expandTokenVariants(tok);
        const tokCompact = compactForSearch(tok);
        const tokHit = variants.some(
          (v) =>
            s.searchBlob.includes(v) ||
            (tokCompact.length >= 2 && s.compactBlob.includes(tokCompact)),
        );
        if (!tokHit) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;

      const lowerName = s.schemeName.toLowerCase();
      const normName = normalizeForSearch(s.schemeName);
      if (String(s.schemeCode) === qRaw || s.sifCode?.toLowerCase() === qRaw.toLowerCase()) {
        score += 1000;
      }
      if (normName === qNorm) score += 600;
      if (normName.startsWith(qNorm)) score += 300;
      if (lowerName.includes(qRaw.toLowerCase())) score += 160;
      if (qCompact.length >= 3 && s.compactBlob.includes(qCompact)) score += 120;
    }

    // Strongly prioritize active AMFI schemes + Direct/Regular Growth
    if (s.active) score += 80;
    if (s.segment === 'SIF') score += 20;
    if (s.planType === 'Direct') score += 25;
    else if (s.planType === 'Regular') score += 15;
    if (s.optionType === 'Growth') score += 20;

    scored.push({ score, scheme: s });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.scheme.schemeName.localeCompare(b.scheme.schemeName);
  });

  return scored.slice(0, limit).map(({ scheme }) => ({
    schemeCode: scheme.schemeCode,
    schemeName: scheme.schemeName,
    planType: scheme.planType,
    optionType: scheme.optionType,
    amcName: scheme.amcName,
    legalAmcName: scheme.legalAmcName,
    category: scheme.category,
    isinGrowth: scheme.isinGrowth,
    latestNav: scheme.latestNav,
    latestDate: scheme.latestDate,
    segment: scheme.segment,
    sifCode: scheme.sifCode,
    launchDate: scheme.launchDate,
    minInvestment: scheme.minInvestment,
    active: scheme.active,
  }));
}
