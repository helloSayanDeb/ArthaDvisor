/**
 * Multi-tier AMC disclosure link discovery:
 *   Tier 1A — Direct AMC portal HTML + embedded JSON (`__NEXT_DATA__` / CMS payloads)
 *   Tier 1B — Open AdvisorKhoj AMC portfolio directory fallback (for SPA-gated portals)
 *   Tier 2  — Optional headless Playwright Chromium extraction (only when `useBrowser=true`)
 *
 * Strictly complies with anti-bot boundaries: never attempts to bypass CAPTCHA/WAF blocks.
 */
import { parseDateFromText } from '@/lib/ingestion/holdingsVerifier';

export interface DiscoveredDisclosureAsset {
  url: string;
  filename: string;
  detectedDate: string | null;
  yearMonth: string | null;
  score: number;
  source: 'html' | 'json_api' | 'advisorkhoj' | 'browser';
}

const DISCLOSURE_KEYWORDS_RE =
  /\b(monthly|portfolio|sebi|disclosure|consolidated|scheme|holdings?|asset)\b/i;

const EXCLUSION_KEYWORDS_RE =
  /(?:^|[^a-z])(ter|commission|sid|kim|sai|voting|addendum|stewardship|proxy|notice|circular|factsheet|risk-?o-?meter|top-?10|branches?|unclaimed|kyc|grievance|nav[-_\s]*(?:history|after)|dividend[-_\s]*history|brokerage|remuneration|csr|tracking[-_\s]*difference|money[-_\s]*market[-_\s]*transactions|amc[-_\s]*own|alignment[-_\s]*of[-_\s]*interest|issuerwise[-_\s]*disclosures?|fortnightly|monthly[-_\s]*overlap)(?=$|[^a-z0-9])/i;

const ASSET_EXT_RE = /\.(?:xlsx?|zip|csv|pdf)(?:[?#].*)?$/i;
// Allows spaces inside href="..." and JSON string literals so spaced filenames extract properly
const URL_IN_HTML_OR_JSON_RE =
  /(?:href\s*=\s*["']|["'])((?:https?:)?\/\/[^"'<>\\\r\n]+\.(?:xlsx?|zip|csv|pdf)(?:\?[^"'<>\\\r\n]*)?|\/[^"'<>\\\r\n]+\.(?:xlsx?|zip|csv|pdf)(?:\?[^"'<>\\\r\n]*)?)["']/gi;

const MONTHS_ABBR: Record<string, { mm: string; days: string }> = {
  jan: { mm: '01', days: '31' },
  january: { mm: '01', days: '31' },
  feb: { mm: '02', days: '28' },
  february: { mm: '02', days: '28' },
  mar: { mm: '03', days: '31' },
  march: { mm: '03', days: '31' },
  apr: { mm: '04', days: '30' },
  april: { mm: '04', days: '30' },
  may: { mm: '05', days: '31' },
  jun: { mm: '06', days: '30' },
  june: { mm: '06', days: '30' },
  jul: { mm: '07', days: '31' },
  july: { mm: '07', days: '31' },
  aug: { mm: '08', days: '31' },
  august: { mm: '08', days: '31' },
  sep: { mm: '09', days: '30' },
  sept: { mm: '09', days: '30' },
  september: { mm: '09', days: '30' },
  oct: { mm: '10', days: '31' },
  october: { mm: '10', days: '31' },
  nov: { mm: '11', days: '30' },
  november: { mm: '11', days: '30' },
  dec: { mm: '12', days: '31' },
  december: { mm: '12', days: '31' },
};

export const FETCH_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-IN,en;q=0.9',
};

/**
 * Extracts best-effort YYYY-MM-DD disclosure date from an asset URL or anchor label.
 */
export function detectDateFromAssetText(text: string): string | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  })();

  const exact = parseDateFromText(decoded);
  if (exact) return exact;

  // Compact ddmmyyyy like Monthly_Portfolio_30102026 or 31102026_abslmf
  const ddmmyyyy = /(?:^|[^0-9])(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20\d{2})(?=$|[^0-9])/.exec(
    decoded,
  );
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  }

  // Month+Year like Oct2026, Oct_26, October-2026, Oct%2026 (ignore day numbers like Aug31)
  const maxAllowedYr = (new Date().getUTCFullYear() % 100) + 1;
  const mY =
    /(?:^|[^a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-_\s]*(\d{2,4})(?=$|[^0-9])/i.exec(
      decoded,
    );
  if (mY) {
    const info = MONTHS_ABBR[mY[1].toLowerCase()];
    if (info) {
      if (mY[2].length === 2) {
        const twoDigit = Number.parseInt(mY[2], 10);
        if (twoDigit >= 15 && twoDigit <= maxAllowedYr) {
          return `20${mY[2]}-${info.mm}-${info.days}`;
        }
      } else if (mY[2].startsWith('20')) {
        return `${mY[2]}-${info.mm}-${info.days}`;
      }
    }
  }

  return null;
}

export function scoreDisclosureLink(
  url: string,
  linkText = '',
  preferredKeywords?: string[],
): number {
  const decoded = (() => {
    try {
      return decodeURIComponent(url);
    } catch {
      return url;
    }
  })();

  if (!ASSET_EXT_RE.test(decoded)) return -1;

  // Test noise exclusions against filename + anchor text so ancestor folders like "/Monthly_Portfolio_and_RiskoMeter/" never block the main workbook
  const filenamePart = decoded.split('/').pop()?.split('?')[0] ?? decoded;
  const filenameAndText = `${filenamePart} ${linkText}`.toLowerCase();
  if (EXCLUSION_KEYWORDS_RE.test(filenameAndText)) return -1;

  const combined = `${decoded} ${linkText}`.toLowerCase();
  let score = 0;
  if (DISCLOSURE_KEYWORDS_RE.test(combined)) score += 4;
  if (/portfolio/i.test(combined)) score += 3;
  if (/monthly/i.test(combined)) score += 3;
  if (/consolidated|all[-_\s]*schemes?|sebi/i.test(combined)) score += 2;
  if (/\.xlsx?(?:[?#].*)?$/i.test(decoded)) score += 4;
  else if (/\.zip(?:[?#].*)?$/i.test(decoded)) score += 3;
  else if (/\.csv(?:[?#].*)?$/i.test(decoded)) score += 2;
  else if (/\.pdf(?:[?#].*)?$/i.test(decoded)) score += 1;

  if (preferredKeywords?.length) {
    for (const kw of preferredKeywords) {
      if (combined.includes(kw.toLowerCase())) score += 3;
    }
  }

  const detectedDate = detectDateFromAssetText(combined);
  if (detectedDate) {
    // Boost recent months heavily so latest disclosures naturally rank first
    const ymNum = Number.parseInt(detectedDate.slice(0, 7).replace('-', ''), 10);
    if (Number.isFinite(ymNum)) {
      score += 5 + Math.max(0, ymNum - 202400);
    }
  }

  return score;
}

function isAntiBotWall(html: string, status: number): boolean {
  if (status === 401 || status === 403 || status === 429) return true;
  const lower = html.slice(0, 8192).toLowerCase();
  return (
    /<title>[^<]*(just a moment|attention required|access denied|cloudflare|captcha)/i.test(lower) ||
    lower.includes('cf-browser-verification') ||
    lower.includes('hcaptcha.com/1/api.js') ||
    lower.includes('g-recaptcha')
  );
}

/**
 * Pure parser: extracts and scores disclosure asset links from HTML or embedded JSON strings
 * (e.g. Next.js `__NEXT_DATA__`). Exposed for unit testing and reuse by Tier 1A / Tier 2.
 */
export function extractLinksFromHtml(
  html: string,
  baseUrl: string,
  options: {
    source?: DiscoveredDisclosureAsset['source'];
    preferredKeywords?: string[];
    externalOnlyHost?: string;
    excludeSubstrings?: string[];
  } = {},
): DiscoveredDisclosureAsset[] {
  const { source = 'html', preferredKeywords, externalOnlyHost, excludeSubstrings } = options;

  // Map href -> anchor label text when available
  const anchorTextMap = new Map<string, string>();
  const anchorRe = /<a[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,240}?)<\/a>/gi;
  let am: RegExpExecArray | null;
  while ((am = anchorRe.exec(html)) !== null) {
    const cleanText = am[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (cleanText) anchorTextMap.set(am[1], cleanText);
  }

  // Unescape JSON forward slashes (`https:\/\/...` inside Next.js scripts)
  const normalizedHtml = html.replace(/\\\//g, '/');

  const seen = new Set<string>();
  const assets: DiscoveredDisclosureAsset[] = [];

  let m: RegExpExecArray | null;
  const re = new RegExp(URL_IN_HTML_OR_JSON_RE.source, 'gi');
  while ((m = re.exec(normalizedHtml)) !== null) {
    const rawMatched = m[1];
    if (!rawMatched) continue;
    const rawHref = rawMatched.replace(/&amp;/gi, '&').replace(/&#x2F;/gi, '/').trim();

    let resolvedUrl: string;
    try {
      resolvedUrl = new URL(encodeURIPathOnly(rawHref), baseUrl).href;
    } catch {
      continue;
    }

    if (externalOnlyHost && resolvedUrl.toLowerCase().includes(externalOnlyHost.toLowerCase())) {
      continue;
    }
    if (excludeSubstrings?.some((sub) => resolvedUrl.toLowerCase().includes(sub.toLowerCase()))) {
      continue;
    }
    if (seen.has(resolvedUrl)) continue;
    seen.add(resolvedUrl);

    const anchorText = anchorTextMap.get(rawMatched) ?? '';
    const score = scoreDisclosureLink(resolvedUrl, anchorText, preferredKeywords);
    if (score < 0) continue;

    const detectedDate =
      detectDateFromAssetText(resolvedUrl) ?? (anchorText ? detectDateFromAssetText(anchorText) : null);
    const filename =
      resolvedUrl
        .split('/')
        .pop()
        ?.split('?')[0]
        ?.split('#')[0] ?? 'disclosure';

    assets.push({
      url: resolvedUrl,
      filename: decodeURIComponentSafe(filename),
      detectedDate,
      yearMonth: detectedDate ? detectedDate.slice(0, 7) : null,
      score,
      source: normalizedHtml.includes('__NEXT_DATA__') && !anchorText ? 'json_api' : source,
    });
  }

  return assets.sort((a, b) => b.score - a.score || (b.detectedDate ?? '').localeCompare(a.detectedDate ?? ''));
}

function decodeURIComponentSafe(val: string): string {
  try {
    return decodeURIComponent(val);
  } catch {
    return val;
  }
}

function encodeURIPathOnly(url: string): string {
  // Only replace literal spaces if URL has unescaped spaces in path/query
  return url.includes(' ') ? url.replace(/ /g, '%20') : url;
}

/**
 * Tier 1A: crawls direct AMC portal URL (static HTML + embedded CMS JSON).
 */
export async function discoverAssetsFromHtml(
  portalUrl: string,
  options: {
    preferredKeywords?: string[];
    baseUrl?: string;
    timeoutMs?: number;
  } = {},
): Promise<{ assets: DiscoveredDisclosureAsset[]; blockedByAntiBot: boolean }> {
  const { baseUrl = portalUrl, timeoutMs = 15000, preferredKeywords } = options;

  try {
    const res = await fetch(portalUrl, {
      headers: FETCH_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      return { assets: [], blockedByAntiBot: true };
    }
    if (!res.ok) return { assets: [], blockedByAntiBot: false };

    const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
    if (
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml') &&
      !contentType.includes('application/json')
    ) {
      return { assets: [], blockedByAntiBot: false };
    }

    const body = await res.text();
    const assets = extractLinksFromHtml(body, baseUrl, { source: 'html', preferredKeywords });

    // Only classify as anti-bot block when zero valid disclosure links were extracted
    if (assets.length === 0 && isAntiBotWall(body, res.status)) {
      return { assets: [], blockedByAntiBot: true };
    }

    return { assets, blockedByAntiBot: false };
  } catch {
    return { assets: [], blockedByAntiBot: false };
  }
}

/**
 * Verified canonical mapping from internal AMFI AMC slug -> AdvisorKhoj label.
 */
export const ADVISORKHOJ_LABEL_BY_SLUG: Record<string, string> = {
  '360-one': '360 ONE Mutual Fund',
  abakkus: 'Abakkus Mutual Fund',
  'aditya-birla-sun-life': 'Aditya Birla Sun Life Mutual Fund',
  'angel-one': 'Angel One Mutual Fund',
  axis: 'Axis Mutual Fund',
  'bajaj-finserv': 'Bajaj Finserv Mutual Fund',
  bandhan: 'Bandhan Mutual Fund',
  'bank-of-india': 'Bank of India Mutual Fund',
  'baroda-bnp-paribas': 'Baroda BNP Paribas Mutual Fund',
  'canara-robeco': 'Canara Robeco Mutual Fund',
  capitalmind: 'Capitalmind Mutual Fund',
  choice: 'Choice Mutual Fund',
  dsp: 'DSP Mutual Fund',
  edelweiss: 'Edelweiss Mutual Fund',
  'franklin-templeton': 'Franklin Templeton Mutual Fund',
  groww: 'Groww Mutual Fund',
  hdfc: 'HDFC Mutual Fund',
  helios: 'Helios Mutual Fund',
  hsbc: 'HSBC Mutual Fund',
  'icici-prudential': 'ICICI Prudential Mutual Fund',
  invesco: 'Invesco Mutual Fund',
  iti: 'ITI Mutual Fund',
  'jio-blackrock': 'Jio BlackRock Mutual Fund',
  'jm-financial': 'JM Financial Mutual Fund',
  'kotak-mahindra': 'Kotak Mahindra Mutual Fund',
  lic: 'LIC Mutual Fund',
  'mahindra-manulife': 'Mahindra Mutual Fund',
  'mirae-asset': 'Mirae Asset Mutual Fund',
  'motilal-oswal': 'Motilal Oswal Mutual Fund',
  navi: 'Navi Mutual Fund',
  'nippon-india': 'Nippon India Mutual Fund',
  nj: 'NJ Mutual Fund',
  'old-bridge': 'Old Bridge Mutual Fund',
  'pgim-india': 'PGIM India Mutual Fund',
  ppfas: 'PPFAS Mutual Fund',
  quant: 'Quant Mutual Fund',
  quantum: 'Quantum Mutual Fund',
  samco: 'Samco Mutual Fund',
  sbi: 'SBI Mutual Fund',
  shriram: 'Shriram Mutual Fund',
  sundaram: 'Sundaram Mutual Fund',
  tata: 'Tata Mutual Fund',
  taurus: 'Taurus Mutual Fund',
  'the-wealth-company': 'The Wealth Company Mutual Fund',
  trust: 'Trust Mutual Fund',
  unifi: 'Unifi Mutual Fund',
  union: 'Union Mutual Fund',
  uti: 'UTI Mutual Fund',
  'whiteoak-capital': 'WhiteOak Capital Mutual Fund',
  'zerodha-case': 'Zerodha Mutual Fund',
};

/**
 * Tier 1B: discovers official AMC disclosure links indexed on AdvisorKhoj's public directory.
 */
export async function discoverViaAdvisorKhoj(
  amcSlug: string,
  year: number,
  explicitLabel?: string,
  preferredKeywords?: string[],
): Promise<DiscoveredDisclosureAsset[]> {
  const label = explicitLabel ?? ADVISORKHOJ_LABEL_BY_SLUG[amcSlug];
  if (!label) return [];

  const candidates = [
    `https://www.advisorkhoj.com/mutual-funds-research/mutual-fund-portfolio/${label.replace(/\s+/g, '-')}/${year}`,
    `https://www.advisorkhoj.com/mutual-funds-research/mutual-fund-portfolio/${encodeURIComponent(label)}/${year}`,
  ];

  for (const url of candidates) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(url, {
          headers: FETCH_HEADERS,
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          if (res.status >= 500 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 400));
            continue;
          }
          break;
        }

        const html = await res.text();
        const assets = extractLinksFromHtml(html, url, {
          source: 'advisorkhoj',
          preferredKeywords,
          excludeSubstrings: ['advisorkhoj.com'],
        });
        if (assets.length > 0) return assets;
        break;
      } catch {
        break;
      }
    }
  }

  return [];
}

export type BrowserHtmlFetcher = (
  url: string,
  timeoutMs?: number,
) => Promise<{ html: string; finalUrl: string; status: number } | null>;

/**
 * Tier 2: delegates SPA rendering & XHR capture to an injected headless browser fetcher
 * (provided by CLI / GitHub Actions runner; omitted in serverless builds).
 */
export async function discoverWithPlaywrightBrowser(
  portalUrl: string,
  options: {
    timeoutMs?: number;
    preferredKeywords?: string[];
    browserFetcher?: BrowserHtmlFetcher;
  } = {},
): Promise<{ assets: DiscoveredDisclosureAsset[]; blockedByAntiBot: boolean }> {
  const { timeoutMs = 12000, preferredKeywords, browserFetcher } = options;
  if (!browserFetcher) {
    return { assets: [], blockedByAntiBot: false };
  }

  try {
    const res = await browserFetcher(portalUrl, timeoutMs);
    if (!res) return { assets: [], blockedByAntiBot: false };

    const assets = extractLinksFromHtml(res.html, res.finalUrl || portalUrl, {
      source: 'browser',
      preferredKeywords,
    });

    if (assets.length === 0 && isAntiBotWall(res.html, res.status)) {
      return { assets: [], blockedByAntiBot: true };
    }
    return { assets, blockedByAntiBot: false };
  } catch {
    return { assets: [], blockedByAntiBot: false };
  }
}
