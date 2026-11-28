import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';

export type CrawlStrategy = 'static_html' | 'json_api' | 'browser_spa' | 'manual_only';

export interface AmcDisclosureAdapter {
  amcId: string;
  amcName: string;
  sourceUrl: string;
  /** Legacy static direct-file URLs if any (preserved for backward compatibility) */
  disclosureUrls: string[];
  /** Portal pages to scan for HTML / Next.js JSON links or SPA browser fallback */
  portalUrls: string[];
  crawlStrategy: CrawlStrategy;
  advisorkhojSlug?: string;
  preferredKeywords?: string[];
  notes: string;
}

/**
 * Maps SIF NAVAll.txt strategy brand names to their parent AMFI Mutual Fund slug (`amcId`)
 * so SIF portfolios stay organized under the 56 AMFI fund houses.
 */
export const SIF_BRAND_TO_PARENT_AMC_SLUG: Record<string, string> = {
  altiva: 'edelweiss',
  apex: 'aditya-birla-sun-life',
  arthaya: 'iti',
  arudha: 'bandhan',
  dynasif: '360-one',
  isif: 'icici-prudential',
  magnum: 'sbi',
  qsif: 'quant',
  titanium: 'tata',
  wsif: 'whiteoak-capital',
  diviniti: 'iti',
  eminence: 'mirae-asset',
  infinity: 'invesco',
  msif: 'motilal-oswal',
  platinum: 'kotak-mahindra',
  prism: 'ppfas',
  redhex: 'nippon-india',
  summit: 'sundaram',
  sapphire: 'axis',
  select: 'hdfc',
};

const DIRECTORY_ID_TO_ADAPTER_SLUG: Record<string, string> = {
  'zerodha-mf': 'zerodha-case',
  'alphagrep-mf': 'alphagrep',
};

const DIRECTORY_CRAWL_STRATEGY_OVERRIDES: Record<string, CrawlStrategy> = {
  choice: 'browser_spa',
  ask: 'browser_spa',
  lakshya: 'browser_spa',
  alphagrep: 'json_api',
  'the-wealth-company': 'browser_spa',
  'canara-robeco': 'browser_spa',
  taurus: 'browser_spa',
  navi: 'browser_spa',
  'pgim-india': 'browser_spa',
  union: 'browser_spa',
  'jm-financial': 'browser_spa',
  'angel-one': 'browser_spa',
  hsbc: 'static_html',
  bandhan: 'browser_spa',
  'jio-blackrock': 'browser_spa',
  'mahindra-manulife': 'browser_spa',
};

export function resolveSifAmcSlug(sifBrandName: string): string | null {
  const lower = sifBrandName.toLowerCase().trim();
  const firstToken = lower.replace(/\s*sif.*$/i, '').replace(/[^a-z0-9]/g, '');
  if (SIF_BRAND_TO_PARENT_AMC_SLUG[firstToken]) {
    return SIF_BRAND_TO_PARENT_AMC_SLUG[firstToken];
  }
  const sifDirEntry = AMC_AND_SIF_DIRECTORY.find(
    (e) =>
      e.segment === 'SIF' &&
      (e.shortName.toLowerCase() === lower || lower.includes(e.shortName.replace(/\s*sif$/i, '').toLowerCase())),
  );
  if (sifDirEntry?.mfId) {
    const parentMf = AMC_AND_SIF_DIRECTORY.find(
      (e) => e.segment === 'MF' && e.mfId === sifDirEntry.mfId,
    );
    if (parentMf) {
      return (
        DIRECTORY_ID_TO_ADAPTER_SLUG[parentMf.id] ??
        parentMf.shortName
          .toLowerCase()
          .replace(/mutual fund/gi, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 48)
      );
    }
  }
  return null;
}

const CURATED_ADAPTER_OVERRIDES: Record<string, AmcDisclosureAdapter> = {
  ppfas: {
    amcId: 'ppfas',
    amcName: 'PPFAS Mutual Fund',
    sourceUrl: 'https://amc.ppfas.com/downloads/portfolio-disclosure/',
    disclosureUrls: [],
    portalUrls: ['https://amc.ppfas.com/downloads/portfolio-disclosure/'],
    crawlStrategy: 'static_html',
    advisorkhojSlug: 'PPFAS-Mutual-Fund',
    preferredKeywords: ['monthly', 'portfolio'],
    notes: 'Direct SEBI statutory monthly disclosure portal (PPFAS).',
  },
  hdfc: {
    amcId: 'hdfc',
    amcName: 'HDFC Mutual Fund',
    sourceUrl: 'https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio',
    disclosureUrls: [],
    portalUrls: ['https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio'],
    crawlStrategy: 'static_html',
    advisorkhojSlug: 'HDFC-Mutual-Fund',
    preferredKeywords: ['monthly', 'hdfc'],
    notes: 'HDFC Mutual Fund statutory monthly portfolio disclosures (per-scheme XLSX).',
  },
  sbi: {
    amcId: 'sbi',
    amcName: 'SBI Mutual Fund',
    sourceUrl: 'https://www.sbimf.com/portfolios',
    disclosureUrls: [],
    portalUrls: ['https://www.sbimf.com/portfolios'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'SBI-Mutual-Fund',
    preferredKeywords: ['all-schemes', 'monthly'],
    notes: 'SBI MF statutory monthly portfolio disclosures (consolidated workbook + AdvisorKhoj).',
  },
  'icici-prudential': {
    amcId: 'icici-prudential',
    amcName: 'ICICI Prudential Mutual Fund',
    sourceUrl: 'https://www.icicipruamc.com/media-center/downloads?currentTabFilter=PortfolioDisclosures',
    disclosureUrls: [],
    portalUrls: ['https://www.icicipruamc.com/media-center/downloads?currentTabFilter=PortfolioDisclosures'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'ICICI-Prudential-Mutual-Fund',
    preferredKeywords: ['monthly-portfolio'],
    notes: 'ICICI Prudential MF monthly portfolio ZIP archive via AdvisorKhoj + SPA.',
  },
  'nippon-india': {
    amcId: 'nippon-india',
    amcName: 'Nippon India Mutual Fund',
    sourceUrl: 'https://mf.nipponindiaim.com/investor-service/downloads/factsheet-and-other-disclosures',
    disclosureUrls: [],
    portalUrls: ['https://mf.nipponindiaim.com/investor-service/downloads/factsheet-and-other-disclosures'],
    crawlStrategy: 'static_html',
    advisorkhojSlug: 'Nippon-India-Mutual-Fund',
    preferredKeywords: ['monthly-portfolio'],
    notes: 'Nippon India MF consolidated monthly disclosure workbook.',
  },
  axis: {
    amcId: 'axis',
    amcName: 'Axis Mutual Fund',
    sourceUrl: 'https://www.axismf.com/statutory-disclosures',
    disclosureUrls: [],
    portalUrls: ['https://www.axismf.com/statutory-disclosures'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'Axis-Mutual-Fund',
    preferredKeywords: ['portfolio', 'monthly'],
    notes: 'Axis MF statutory disclosures (SPA / AdvisorKhoj).',
  },
  'kotak-mahindra': {
    amcId: 'kotak-mahindra',
    amcName: 'Kotak Mahindra Mutual Fund',
    sourceUrl: 'https://www.kotakmf.com/Information/forms-and-downloads',
    disclosureUrls: [],
    portalUrls: [
      'https://www.kotakmf.com/Information/statutory-disclosure',
      'https://www.kotakmf.com/Information/forms-and-downloads',
    ],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'Kotak-Mahindra-Mutual-Fund',
    preferredKeywords: ['consolidated', 'sebi'],
    notes: 'Kotak Mahindra MF consolidated SEBI portfolio workbook.',
  },
  uti: {
    amcId: 'uti',
    amcName: 'UTI Mutual Fund',
    sourceUrl: 'https://www.utimf.com/statutory-disclosures/portfolio-disclosure',
    disclosureUrls: [],
    portalUrls: ['https://www.utimf.com/statutory-disclosures/portfolio-disclosure'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'UTI-Mutual-Fund',
    notes: 'UTI MF statutory disclosure ZIP pack (Sebi Exposure workbook).',
  },
  'mirae-asset': {
    amcId: 'mirae-asset',
    amcName: 'Mirae Asset Mutual Fund',
    sourceUrl: 'https://www.miraeassetmf.co.in/downloads/portfolio',
    disclosureUrls: [],
    portalUrls: ['https://www.miraeassetmf.co.in/downloads/portfolio'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'Mirae-Asset-Mutual-Fund',
    notes: 'Mirae Asset monthly portfolio downloads.',
  },
  dsp: {
    amcId: 'dsp',
    amcName: 'DSP Mutual Fund',
    sourceUrl: 'https://www.dspim.com/mandatory-disclosures/portfolio-disclosures',
    disclosureUrls: [],
    portalUrls: ['https://www.dspim.com/mandatory-disclosures/portfolio-disclosures'],
    crawlStrategy: 'static_html',
    advisorkhojSlug: 'DSP-Mutual-Fund',
    preferredKeywords: ['monthend', 'portfolio', 'isin'],
    notes: 'DSP MF monthly disclosures (direct portal + AdvisorKhoj ZIP).',
  },
  'zerodha-case': {
    amcId: 'zerodha-case',
    amcName: 'Zerodha CASE Mutual Fund',
    sourceUrl: 'https://www.zerodhafundhouse.com/resources/disclosures',
    disclosureUrls: [],
    portalUrls: ['https://www.zerodhafundhouse.com/resources/disclosures'],
    crawlStrategy: 'browser_spa',
    advisorkhojSlug: 'Zerodha-Mutual-Fund',
    preferredKeywords: ['monthly', 'portfolio'],
    notes: 'Zerodha Fund House static & SPA disclosure portal.',
  },
  'whiteoak-capital': {
    amcId: 'whiteoak-capital',
    amcName: 'WhiteOak Capital Mutual Fund',
    sourceUrl: 'https://mf.whiteoakamc.com/regulatory-disclosures/scheme-portfolios',
    disclosureUrls: [],
    portalUrls: ['https://mf.whiteoakamc.com/regulatory-disclosures/scheme-portfolios'],
    crawlStrategy: 'json_api',
    advisorkhojSlug: 'WhiteOak-Capital-Mutual-Fund',
    preferredKeywords: ['monthly', 'portfolio'],
    notes: 'WhiteOak Capital MF Strapi CMS scheme-portfolios JSON API + portal.',
  },
  invesco: {
    amcId: 'invesco',
    amcName: 'Invesco Mutual Fund',
    sourceUrl: 'https://www.invescomutualfund.com/literature-forms/monthly-holdings',
    disclosureUrls: [],
    portalUrls: ['https://www.invescomutualfund.com/literature-forms/monthly-holdings'],
    crawlStrategy: 'json_api',
    advisorkhojSlug: 'Invesco-Mutual-Fund',
    preferredKeywords: ['monthly', 'holdings'],
    notes: 'Invesco Mutual Fund CompleteMonthlyHoldings JSON API + portal.',
  },
  nj: {
    amcId: 'nj',
    amcName: 'NJ Mutual Fund',
    sourceUrl: 'https://www.njmutualfund.com/njmf-download?nme=127',
    disclosureUrls: [],
    portalUrls: ['https://www.njmutualfund.com/njmf-download?nme=127'],
    crawlStrategy: 'json_api',
    advisorkhojSlug: 'NJ-Mutual-Fund',
    preferredKeywords: ['monthly', 'portfolio'],
    notes: 'NJ Mutual Fund njmf-download JSON API + portal.',
  },
  alphagrep: {
    amcId: 'alphagrep',
    amcName: 'AlphaGrep Mutual Fund',
    sourceUrl: 'https://www.alphagrepmf.ai/disclosures',
    disclosureUrls: [],
    portalUrls: ['https://www.alphagrepmf.ai/disclosures'],
    crawlStrategy: 'json_api',
    preferredKeywords: ['monthly', 'portfolio'],
    notes: 'AlphaGrep Mutual Fund Strapi CMS portfolios JSON API + Angular disclosures portal.',
  },
  'il-fs-idf': {
    amcId: 'il-fs-idf',
    amcName: 'IL&FS Mutual Fund (IDF)',
    sourceUrl: 'https://www.ilfsinfrafund.com/other.html',
    disclosureUrls: [],
    portalUrls: ['https://www.ilfsinfrafund.com/other.html'],
    crawlStrategy: 'static_html',
    preferredKeywords: ['half-yearly', 'portfolio', 'idf'],
    notes: 'IL&FS Mutual Fund (IDF) statutory Half-Yearly IDF portfolio disclosures.',
  },
};

function buildAdaptersFromDirectory(): Record<string, AmcDisclosureAdapter> {
  const result: Record<string, AmcDisclosureAdapter> = { ...CURATED_ADAPTER_OVERRIDES };

  for (const entry of AMC_AND_SIF_DIRECTORY) {
    if (entry.segment !== 'MF') continue;
    const slug =
      DIRECTORY_ID_TO_ADAPTER_SLUG[entry.id] ??
      entry.shortName
        .toLowerCase()
        .replace(/mutual fund/gi, '')
        .replace(/asset management.*$/gi, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    if (!slug || result[slug]) continue;

    result[slug] = {
      amcId: slug,
      amcName: entry.shortName,
      sourceUrl: entry.disclosuresUrl,
      disclosureUrls: [],
      portalUrls: entry.disclosuresUrl.includes('amfiindia.com') ? [] : [entry.disclosuresUrl],
      crawlStrategy:
        DIRECTORY_CRAWL_STRATEGY_OVERRIDES[slug] ??
        (entry.disclosuresUrl.includes('amfiindia.com') ? 'manual_only' : 'static_html'),
      notes: `${entry.shortName} SEBI statutory disclosure portal.`,
    };
  }

  return result;
}

export const AMC_DISCLOSURE_ADAPTERS: Record<string, AmcDisclosureAdapter> = buildAdaptersFromDirectory();
