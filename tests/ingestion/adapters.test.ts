import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AMC_DISCLOSURE_ADAPTERS } from '@/lib/ingestion/adapters';
import { ADVISORKHOJ_LABEL_BY_SLUG } from '@/lib/ingestion/disclosureCrawler';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';

const BOUTIQUE_AMCS = [
  'the-wealth-company',
  'abakkus',
  'choice',
  'carnelian',
  'ask',
  'lakshya',
  'monarch',
  'alphagrep',
] as const;

const SPA_BOUTIQUE_AMCS = ['choice', 'ask', 'lakshya', 'the-wealth-company'] as const;
const STATIC_BOUTIQUE_AMCS = ['abakkus', 'carnelian', 'monarch'] as const;
const JSON_BOUTIQUE_AMCS = ['alphagrep'] as const;

// 6 AMCs genuinely absent from AdvisorKhoj's 50-AMC dropdown directory
const AMCS_ABSENT_FROM_ADVISORKHOJ = new Set([
  'alphagrep',
  'ask',
  'carnelian',
  'il-fs-idf',
  'lakshya',
  'monarch',
]);

describe('AMC_DISCLOSURE_ADAPTERS & AMC_AND_SIF_DIRECTORY integrity', () => {
  const manifestPath = path.join(process.cwd(), 'data', 'holdings', 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) as {
    amcStatuses: Record<string, { amcId: string; amcName: string }>;
  };
  const manifestSlugs = Object.keys(manifest.amcStatuses);

  it('aligns all 56 manifest AMC slugs 1:1 with AMC_DISCLOSURE_ADAPTERS and zero orphan keys', () => {
    expect(manifestSlugs).toHaveLength(56);
    expect(Object.keys(AMC_DISCLOSURE_ADAPTERS)).toHaveLength(56);

    for (const slug of manifestSlugs) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug], `Missing adapter for manifest slug "${slug}"`).toBeDefined();
      expect(AMC_DISCLOSURE_ADAPTERS[slug].amcId).toBe(slug);
    }

    expect(AMC_DISCLOSURE_ADAPTERS.zerodha).toBeUndefined();
    expect(AMC_DISCLOSURE_ADAPTERS['alphagrep-investment-management']).toBeUndefined();
    expect(AMC_DISCLOSURE_ADAPTERS['zerodha-case']).toBeDefined();
    expect(AMC_DISCLOSURE_ADAPTERS.alphagrep).toBeDefined();
  });

  it('wires all 8 boutique AMCs to official https:// statutory disclosure URLs with zero amfiindia.com fallbacks', () => {
    for (const slug of BOUTIQUE_AMCS) {
      const adapter = AMC_DISCLOSURE_ADAPTERS[slug];
      expect(adapter, `Missing adapter for boutique AMC "${slug}"`).toBeDefined();
      expect(adapter.sourceUrl.startsWith('https://')).toBe(true);
      expect(adapter.sourceUrl).not.toContain('amfiindia.com');
      expect(adapter.portalUrls.length).toBeGreaterThanOrEqual(1);
      expect(adapter.portalUrls.every((u) => u.startsWith('https://') && !u.includes('amfiindia.com'))).toBe(true);
      expect(adapter.crawlStrategy).not.toBe('manual_only');
    }

    for (const slug of SPA_BOUTIQUE_AMCS) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('browser_spa');
    }
    for (const slug of STATIC_BOUTIQUE_AMCS) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('static_html');
    }
    for (const slug of JSON_BOUTIQUE_AMCS) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('json_api');
    }

    expect(AMC_DISCLOSURE_ADAPTERS.alphagrep.advisorkhojSlug).toBeUndefined();

    // Verify zero amfiindia.com/research-information or generic NAV URLs remain on MF entries in AMC_AND_SIF_DIRECTORY
    const mfEntries = AMC_AND_SIF_DIRECTORY.filter((entry) => entry.segment === 'MF');
    expect(mfEntries).toHaveLength(56);
    for (const entry of mfEntries) {
      expect(entry.disclosuresUrl).not.toContain('amfiindia.com');
      expect(entry.factsheetUrl).not.toContain('amfiindia.com');
    }
  });

  it('maps all 50 AdvisorKhoj-supported manifest AMCs cleanly without fabricated entries for the 6 absent AMCs', () => {
    const supportedSlugs = manifestSlugs.filter((s) => !AMCS_ABSENT_FROM_ADVISORKHOJ.has(s));
    expect(supportedSlugs).toHaveLength(50);
    expect(Object.keys(ADVISORKHOJ_LABEL_BY_SLUG)).toHaveLength(50);

    for (const slug of supportedSlugs) {
      expect(ADVISORKHOJ_LABEL_BY_SLUG[slug], `Missing AdvisorKhoj label for "${slug}"`).toBeTruthy();
    }
    for (const absentSlug of AMCS_ABSENT_FROM_ADVISORKHOJ) {
      expect(ADVISORKHOJ_LABEL_BY_SLUG[absentSlug]).toBeUndefined();
    }
  });

  it('assigns json_api, browser_spa, and static_html crawl strategies accurately across M2 adapters', () => {
    for (const slug of ['invesco', 'whiteoak-capital', 'nj', 'alphagrep'] as const) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('json_api');
      expect(AMC_DISCLOSURE_ADAPTERS[slug].portalUrls.length).toBeGreaterThanOrEqual(1);
    }
    for (const slug of ['invesco', 'whiteoak-capital', 'nj'] as const) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].advisorkhojSlug).toBeTruthy();
    }

    for (const slug of [
      'canara-robeco',
      'taurus',
      'navi',
      'pgim-india',
      'union',
      'jm-financial',
      'angel-one',
      'bandhan',
      'jio-blackrock',
      'mahindra-manulife',
    ] as const) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('browser_spa');
    }

    for (const slug of [
      'samco',
      'helios',
      'unifi',
      'capitalmind',
      'abakkus',
      'carnelian',
      'monarch',
      'hsbc',
      'il-fs-idf',
    ] as const) {
      expect(AMC_DISCLOSURE_ADAPTERS[slug].crawlStrategy).toBe('static_html');
    }
    expect(AMC_DISCLOSURE_ADAPTERS['il-fs-idf'].preferredKeywords).toContain('half-yearly');
  });
});
