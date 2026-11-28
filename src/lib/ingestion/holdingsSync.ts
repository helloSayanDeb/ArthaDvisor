import fs from 'node:fs/promises';
import path from 'node:path';
import { AMC_DISCLOSURE_ADAPTERS } from '@/lib/ingestion/adapters';
import { BUNDLED_BASELINE_HOLDINGS } from '@/lib/ingestion/baselineHoldings';
import {
  shouldAcceptDisclosureUpdate,
  verifyAndParseHoldingsWorkbook,
} from '@/lib/ingestion/holdingsVerifier';
import { amcNameToSlug, parseAmfiNavAllToCategories } from '@/lib/mf/amfiParser';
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

async function discoverAmcsFromAmfi(): Promise<
  Map<string, { amcName: string; schemes: Array<{ schemeCode: number; schemeName: string; category: string; isinGrowth: string | null }> }>
> {
  const bySlug = new Map<
    string,
    { amcName: string; schemes: Array<{ schemeCode: number; schemeName: string; category: string; isinGrowth: string | null }> }
  >();

  try {
    const res = await fetch('https://portal.amfiindia.com/spages/NAVAll.txt', {
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok) {
      const text = await res.text();
      const parsed = parseAmfiNavAllToCategories(text);
      for (const rows of Object.values(parsed.schemesByCategory)) {
        for (const s of rows) {
          const slug = amcNameToSlug(s.amcName);
          if (!slug) continue;
          if (!bySlug.has(slug)) {
            bySlug.set(slug, { amcName: s.amcName, schemes: [] });
          }
          bySlug.get(slug)!.schemes.push({
            schemeCode: s.schemeCode,
            schemeName: s.schemeName,
            category: s.category,
            isinGrowth: s.isinGrowth,
          });
        }
      }
      if (bySlug.size >= 30) {
        return bySlug;
      }
    }
  } catch {
    // Fallback to known AMFI AMC catalog when offline or upstream unavailable
  }

  for (const amcName of KNOWN_AMFI_FALLBACK_AMCS) {
    const slug = amcNameToSlug(amcName);
    if (!bySlug.has(slug)) {
      bySlug.set(slug, { amcName, schemes: [] });
    }
  }
  return bySlug;
}

async function tryFetchAdapterWorkbook(urls: string[]): Promise<Buffer | null> {
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type')?.toLowerCase() ?? '';
      if (contentType.includes('text/html')) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > 256) return buf;
    } catch {
      // Fall through to baseline
    }
  }
  return null;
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
      return parsed.schemes;
    }
    if ('schemeCode' in parsed && Array.isArray(parsed.holdings)) {
      return [parsed];
    }
  } catch {
    // Not on disk yet
  }
  return [];
}

export async function syncHoldings(
  options: { dryRun?: boolean } = {},
): Promise<SyncHoldingsSummary> {
  const { dryRun = false } = options;
  const dataDir = path.join(process.cwd(), 'data', 'holdings');
  if (!dryRun) {
    await fs.mkdir(dataDir, { recursive: true });
  }

  const now = new Date().toISOString();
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

  for (const [slug, info] of discoveredAmcs.entries()) {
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

    let finalSchemes: FundHoldingsDocument[] = Array.from(mergedSchemeMap.values());
    let status: AmcSyncStatus['status'] =
      finalSchemes.length > 0 ? 'baseline' : 'manual_upload_needed';
    let notes =
      finalSchemes.length > 0
        ? 'Verified bundled SEBI monthly disclosure baseline.'
        : adapter?.notes ?? 'Direct AMC feed unavailable; manual disclosure XLSX upload supported.';

    if (adapter && adapter.disclosureUrls.length > 0 && finalSchemes.length > 0) {
      const buf = await tryFetchAdapterWorkbook(adapter.disclosureUrls);
      if (buf) {
        const verified = verifyAndParseHoldingsWorkbook(buf);
        const primaryExisting = finalSchemes[0];
        const incomingDate = verified.detectedDisclosureDate ?? primaryExisting.disclosureDate;
        if (
          verified.verification.passed &&
          shouldAcceptDisclosureUpdate(primaryExisting, incomingDate)
        ) {
          finalSchemes = [
            {
              ...primaryExisting,
              disclosureDate: incomingDate,
              lastCheckedAt: now,
              sourceLabel: `Verified AMC Monthly Disclosure (${adapter.amcName})`,
              verification: verified.verification,
              holdings: verified.holdings,
            },
            ...finalSchemes.slice(1),
          ];
          status = 'synced';
          notes = 'Live AMC monthly disclosure synced and verified.';
        } else if (!verified.verification.passed && verified.verification.warnings.length > 0) {
          notes = `Retained verified baseline (${verified.verification.warnings[0]}).`;
        }
      }
    }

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
      lastCheckedAt: now,
      status,
      schemeCount: Math.max(info.schemes.length, finalSchemes.length),
      sourceUrl: adapter?.sourceUrl ?? '',
      notes,
    };
    statusCounts[status] = (statusCounts[status] ?? 0) + 1;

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

    if (!dryRun && finalSchemes.length > 0) {
      const amcPayload = {
        amcId: slug,
        amcName: info.amcName,
        disclosureDate: latestDisclosureDate,
        lastCheckedAt: now,
        schemes: finalSchemes,
      };
      await fs.writeFile(
        path.join(dataDir, `${slug}.json`),
        JSON.stringify(amcPayload, null, 2),
        'utf-8',
      );
    }
  }

  const manifest: HoldingsManifest = {
    version: '2.0.0',
    generatedAt: now,
    lastCheckedAt: now,
    cronScheduleIst: '31 18 * * * UTC (00:01 IST)',
    amcStatuses,
    schemeIndex,
  };

  if (!dryRun) {
    await fs.writeFile(
      path.join(dataDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf-8',
    );
  }

  const amfiSchemesDiscovered = Object.values(amcStatuses).reduce(
    (sum, s) => sum + s.schemeCount,
    0,
  );

  return {
    syncedAt: now,
    dryRun,
    amcCount: Object.keys(amcStatuses).length,
    schemeCount: Object.keys(schemeIndex).length,
    amfiSchemesDiscovered,
    statusCounts,
  };
}
