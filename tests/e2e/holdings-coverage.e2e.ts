import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  excelSerialToIsoDate,
  parseDateFromText,
} from '@/lib/ingestion/holdingsVerifier';
import type { AmcSyncStatus, HoldingsManifest } from '~types/holdings';
import { amcNameToId } from './fixtures/amfi';
import {
  BOUTIQUE_AMC_IDS,
  BOUTIQUE_PORTFOLIO_CSV,
  buildCorruptHtmlUploadBuffer,
  buildDebtHoldingsXlsxBuffer,
  DEBT_PORTFOLIO_CSV,
  HOLDINGS_DOC_119062_HYBRID,
  HOLDINGS_DOC_119092_MONEY_MARKET,
  HOLDINGS_DOC_119824_CREDIT,
  HOLDINGS_DOC_152327_ZERODHA_CLAMPED,
  HOLDINGS_DOC_153403_TREPS_ONLY,
  HOLDINGS_MANIFEST_56_AMCS,
  HOLDINGS_STALE_DATE_DOC,
} from './fixtures/holdings';
import {
  assertNoLucideIcons,
  assertValidCsv,
  assertZeroBrandLeak,
} from './harness/assertions';
import {
  startContractServer,
  type ContractServerHandle,
} from './harness/contractServer';
import { fetchJson } from './harness/httpClient';
import { liveDescribe, startNextServer, type LiveServerHandle } from './harness/mode';
import {
  ApiErrorResponseSchema,
  CronSyncResponseSchema,
  FundHoldingsDocumentSchema,
  HoldingsAmcGroupResponseSchema,
  HoldingsManifestSchema,
  IsoDateSchema,
} from './harness/schemas';

const REPO_ROOT = process.cwd();
const CURRENT_YEAR = new Date().getUTCFullYear();
const AMFI_FALLBACK_URL_RE = /amfiindia\.com\/research-information/i;

function isValidNonFutureIsoDate(dateStr: string, maxYear: number = CURRENT_YEAR): boolean {
  if (!IsoDateSchema.safeParse(dateStr).success) {
    return false;
  }
  const year = Number.parseInt(dateStr.slice(0, 4), 10);
  return year >= 2000 && year <= maxYear;
}

describe('E2E Holdings Coverage, Ingestion Contracts & Repo Invariants', () => {
  let server: ContractServerHandle;

  beforeAll(async () => {
    server = await startContractServer();
  });

  afterAll(async () => {
    await server?.close();
  });

  describe('1. F1 Future-Date Clamping Contracts', () => {
    it('validates Zerodha clamped disclosure fixture despite 24-Jul-2037 bond name', () => {
      const parsed = FundHoldingsDocumentSchema.parse(HOLDINGS_DOC_152327_ZERODHA_CLAMPED);
      const bondRow = parsed.holdings.find((h) => h.isin === 'IN0020230077');
      expect(bondRow?.instrumentName).toContain('24-Jul-2037');
      expect(isValidNonFutureIsoDate(parsed.disclosureDate)).toBe(true);
      expect(Number.parseInt(parsed.disclosureDate.slice(0, 4), 10)).toBeLessThanOrEqual(
        CURRENT_YEAR,
      );
    });

    it('enforces boundary date acceptance (<= currentYear) and rejects future/invalid calendar dates', () => {
      const boundaryValid = `${CURRENT_YEAR}-12-31`;
      const boundaryFuture = `${CURRENT_YEAR + 1}-01-01`;

      expect(IsoDateSchema.safeParse(boundaryValid).success).toBe(true);
      expect(isValidNonFutureIsoDate(boundaryValid)).toBe(true);
      expect(isValidNonFutureIsoDate('2000-01-01')).toBe(true);

      expect(isValidNonFutureIsoDate(boundaryFuture)).toBe(false);
      expect(isValidNonFutureIsoDate('2037-07-24')).toBe(false);
      expect(isValidNonFutureIsoDate('1999-12-31')).toBe(false);

      expect(IsoDateSchema.safeParse('2026-02-30').success).toBe(false);
      expect(IsoDateSchema.safeParse('2026-02-31').success).toBe(false);
      expect(IsoDateSchema.safeParse('2026-13-01').success).toBe(false);
      expect(IsoDateSchema.safeParse('31-10-2026').success).toBe(false);
      expect(IsoDateSchema.safeParse('').success).toBe(false);

      const stale = FundHoldingsDocumentSchema.parse(HOLDINGS_STALE_DATE_DOC);
      expect(isValidNonFutureIsoDate(stale.disclosureDate)).toBe(true);

      // Direct parseDateFromText / excelSerialToIsoDate future-date clamping verification
      expect(parseDateFromText('7.18% GOI - 24-Jul-2037')).toBeNull();
      expect(parseDateFromText('2037-07-24')).toBeNull();
      expect(parseDateFromText(`15-Jan-${CURRENT_YEAR + 1}`)).toBeNull();
      expect(parseDateFromText('PORTFOLIO STATEMENT AS ON 31-Oct-2026')).toBe('2026-10-31');
      expect(parseDateFromText(`31-Dec-${CURRENT_YEAR}`)).toBe(`${CURRENT_YEAR}-12-31`);
      expect(excelSerialToIsoDate(50_000)).toBeNull(); // 2036 -> rejected (> currentYear)
      expect(excelSerialToIsoDate(46_326)).toBe('2026-10-31');
    });

    it('serves /api/holdings/152327 and manifestOverride with clamped non-future disclosure dates', async () => {
      const patchedStatuses: Record<string, AmcSyncStatus> = {
        ...HOLDINGS_MANIFEST_56_AMCS.amcStatuses,
        'zerodha-case': {
          amcId: 'zerodha-case',
          amcName: 'Zerodha CASE Mutual Fund',
          latestDisclosureDate: '2026-10-31',
          lastCheckedAt: '2026-11-28T04:00:00.000Z',
          status: 'synced',
          schemeCount: 25,
          sourceUrl: 'https://www.zerodhafundhouse.com/resources/disclosures',
          notes: 'Clamped disclosure date test override.',
        },
      };
      const overrideManifest: HoldingsManifest = {
        ...HOLDINGS_MANIFEST_56_AMCS,
        amcStatuses: patchedStatuses,
      };

      const overrideServer = await startContractServer({ manifestOverride: overrideManifest });
      try {
        const manifestRes = await fetchJson(`${overrideServer.url}/api/holdings/manifest`, {
          expectedStatus: 200,
          schema: HoldingsManifestSchema,
        });
        const zerodhaStatus = manifestRes.data.amcStatuses['zerodha-case'];
        expect(zerodhaStatus).toBeDefined();
        expect(zerodhaStatus.latestDisclosureDate).toBe('2026-10-31');
        expect(isValidNonFutureIsoDate(zerodhaStatus.latestDisclosureDate ?? '')).toBe(true);

        const schemeRes = await fetchJson(`${overrideServer.url}/api/holdings/152327`, {
          expectedStatus: 200,
          schema: FundHoldingsDocumentSchema,
        });
        expect(schemeRes.data.schemeCode).toBe(152327);
        expect(isValidNonFutureIsoDate(schemeRes.data.disclosureDate)).toBe(true);
        expect(
          schemeRes.data.holdings.some((h) => h.instrumentName.includes('24-Jul-2037')),
        ).toBe(true);
      } finally {
        await overrideServer.close();
      }
    });
  });

  describe('2. F2 Official Boutique Portal URLs & Slug Alignment Contracts', () => {
    it('validates 56-AMC contract manifest has official https:// URLs and zero AMFI fallbacks', () => {
      const manifest = HoldingsManifestSchema.parse(HOLDINGS_MANIFEST_56_AMCS);
      const entries = Object.values(manifest.amcStatuses);
      expect(entries).toHaveLength(56);

      for (const entry of entries) {
        expect(entry.sourceUrl.startsWith('https://')).toBe(true);
        expect(AMFI_FALLBACK_URL_RE.test(entry.sourceUrl)).toBe(false);
        if (entry.latestDisclosureDate !== null) {
          expect(isValidNonFutureIsoDate(entry.latestDisclosureDate)).toBe(true);
        }
      }
    });

    it('aligns boutique AMC slug normalization and serves official boutique URLs via manifestOverride', async () => {
      expect(amcNameToId('AlphaGrep Mutual Fund')).toBe('alphagrep');
      expect(amcNameToId('The Wealth Company Mutual Fund')).toBe('the-wealth-company');
      expect(amcNameToId('Abakkus Mutual Fund')).toBe('abakkus');
      expect(amcNameToId('Choice Mutual Fund')).toBe('choice');
      expect(amcNameToId('Carnelian Mutual Fund')).toBe('carnelian');
      expect(amcNameToId('ASK Mutual Fund')).toBe('ask');
      expect(amcNameToId('Lakshya Mutual Fund')).toBe('lakshya');
      expect(amcNameToId('Monarch Mutual Fund')).toBe('monarch');

      const boutiqueStatuses: Record<string, AmcSyncStatus> = {
        ...HOLDINGS_MANIFEST_56_AMCS.amcStatuses,
      };
      for (const boutiqueId of BOUTIQUE_AMC_IDS) {
        boutiqueStatuses[boutiqueId] = {
          amcId: boutiqueId,
          amcName: `${boutiqueId} Mutual Fund`,
          latestDisclosureDate: '2026-10-31',
          lastCheckedAt: '2026-11-28T04:00:00.000Z',
          status: 'synced',
          schemeCount: 4,
          sourceUrl: `https://official.${boutiqueId}.in/statutory-disclosures`,
          notes: 'Contract override for official boutique statutory portal.',
        };
      }

      const boutiqueServer = await startContractServer({
        manifestOverride: {
          ...HOLDINGS_MANIFEST_56_AMCS,
          amcStatuses: boutiqueStatuses,
        },
      });

      try {
        const res = await fetchJson(`${boutiqueServer.url}/api/holdings/manifest`, {
          expectedStatus: 200,
          schema: HoldingsManifestSchema,
        });
        for (const boutiqueId of BOUTIQUE_AMC_IDS) {
          const entry = res.data.amcStatuses[boutiqueId];
          expect(entry).toBeDefined();
          expect(entry.sourceUrl.startsWith('https://')).toBe(true);
          expect(AMFI_FALLBACK_URL_RE.test(entry.sourceUrl)).toBe(false);
        }
      } finally {
        await boutiqueServer.close();
      }
    });

    it('enforces /api/holdings/[amcOrScheme] 200, 404 (unknown), and 400 (invalid identifier) contracts', async () => {
      const ppfas = await fetchJson(`${server.url}/api/holdings/ppfas`, {
        expectedStatus: 200,
        schema: HoldingsAmcGroupResponseSchema,
      });
      expect(ppfas.data.amcId).toBe('ppfas');

      const zerodha = await fetchJson(`${server.url}/api/holdings/zerodha-case`, {
        expectedStatus: 200,
        schema: HoldingsAmcGroupResponseSchema,
      });
      expect(zerodha.data.schemes.some((s) => s.schemeCode === 152327)).toBe(true);

      // Regular-to-Direct canonicalSchemeCode pointer resolution
      const ppfasRegular = await fetchJson(`${server.url}/api/holdings/122640`, {
        expectedStatus: 200,
        schema: FundHoldingsDocumentSchema,
      });
      expect(ppfasRegular.data.schemeCode).toBe(122640);
      expect(ppfasRegular.data.holdings.length).toBeGreaterThan(0);

      await fetchJson(`${server.url}/api/holdings/unknown-amc-999`, {
        expectedStatus: 404,
        schema: ApiErrorResponseSchema,
      });

      await fetchJson(`${server.url}/api/holdings/999999`, {
        expectedStatus: 404,
        schema: ApiErrorResponseSchema,
      });

      await fetchJson(`${server.url}/api/holdings/${encodeURIComponent('bad$id')}`, {
        expectedStatus: 400,
        schema: ApiErrorResponseSchema,
      });

      await fetchJson(`${server.url}/api/holdings/${'a'.repeat(65)}`, {
        expectedStatus: 400,
        schema: ApiErrorResponseSchema,
      });
    });
  });

  describe('3. F3 CI Workflow Structural Contract', () => {
    it('verifies .github/workflows/sync-holdings.yml schedule, dispatch, permissions, and sync step', () => {
      const workflowPath = path.resolve(REPO_ROOT, '.github/workflows/sync-holdings.yml');
      expect(fs.existsSync(workflowPath)).toBe(true);
      const yml = fs.readFileSync(workflowPath, 'utf8');

      expect(yml).toMatch(/schedule:/);
      expect(yml).toMatch(/cron:\s*['"][^'"]+['"]/);
      expect(yml).toMatch(/workflow_dispatch:/);
      expect(yml).toMatch(/permissions:\s*\r?\n\s+contents:\s*write/);
      expect(yml).toMatch(/uses:\s*actions\/checkout@v4/);
      expect(yml).toMatch(/npm run sync:holdings/);
      expect(yml).toMatch(/dry_run\s*!=\s*['"]true['"]/);
      const pullIdx = yml.indexOf('git pull --rebase');
      const pushIdx = yml.indexOf('git push');
      expect(pullIdx).toBeGreaterThan(-1);
      expect(pushIdx).toBeGreaterThan(pullIdx);
    });
  });

  describe('4. F4-F6 Debt/Credit/Hybrid Holdings Schemas, Upload Buffers & Cron Auth Contracts', () => {
    it('validates Money Market, Credit Quality, Hybrid, and TREPS-only fixtures against schema and contractServer', async () => {
      const docs = [
        HOLDINGS_DOC_119092_MONEY_MARKET,
        HOLDINGS_DOC_119824_CREDIT,
        HOLDINGS_DOC_119062_HYBRID,
        HOLDINGS_DOC_153403_TREPS_ONLY,
        HOLDINGS_DOC_152327_ZERODHA_CLAMPED,
      ];

      for (const fixture of docs) {
        const parsed = FundHoldingsDocumentSchema.parse(fixture);
        const res = await fetchJson(`${server.url}/api/holdings/${parsed.schemeCode}`, {
          expectedStatus: 200,
          schema: FundHoldingsDocumentSchema,
        });
        expect(res.data.schemeCode).toBe(parsed.schemeCode);
        expect(res.data.holdings).toHaveLength(parsed.holdings.length);
      }

      expect(
        HOLDINGS_DOC_119092_MONEY_MARKET.holdings.some(
          (h) => h.isin === 'INE296A14F03' && h.sector === 'CRISIL - A1+',
        ),
      ).toBe(true);
      expect(
        HOLDINGS_DOC_119824_CREDIT.holdings.some((h) => h.sector === 'FITCH AAA(CE)'),
      ).toBe(true);
      expect(
        HOLDINGS_DOC_119062_HYBRID.holdings.some(
          (h) => h.isin === 'INE040A01034' && h.sector === 'Banks' && h.marketCap === 'Other',
        ),
      ).toBe(true);
      expect(HOLDINGS_DOC_153403_TREPS_ONLY.holdings[0]?.weightPct).toBe(100);
    });

    it('round-trips buildDebtHoldingsXlsxBuffer() via XLSX, verifies corrupt HTML buffer, and validates CSV helpers', () => {
      const debtBuf = buildDebtHoldingsXlsxBuffer();
      const wb = XLSX.read(debtBuf, { type: 'buffer' });
      expect(wb.SheetNames.length).toBeGreaterThanOrEqual(1);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });

      expect(String(rows[0]?.[1] ?? '')).toBe('31-Oct-2026');
      const dataRows = rows.slice(3);
      expect(dataRows.length).toBe(6);
      const totalWeight = dataRows.reduce((acc, r) => acc + Number(r[4] ?? 0), 0);
      expect(totalWeight).toBeCloseTo(100, 2);

      const sectors = dataRows.map((r) => String(r[2] ?? ''));
      expect(sectors).toContain('Sovereign');
      expect(sectors).toContain('CRISIL AAA');
      expect(sectors).toContain('CRISIL AA+');
      expect(sectors).toContain('CRISIL - A1+');
      expect(sectors).toContain('Cash & Equivalents');

      const corruptBuf = buildCorruptHtmlUploadBuffer();
      expect(corruptBuf.subarray(0, 2).toString('ascii')).not.toBe('PK');
      const corruptText = corruptBuf.toString('utf8');
      expect(corruptText.toLowerCase()).toContain('<!doctype html>');
      expect(corruptText).toContain('Cloudflare');

      const debtCsvRows = assertValidCsv(DEBT_PORTFOLIO_CSV, [
        'schemeCode',
        'schemeName',
        'amcName',
        'planType',
        'category',
        'costValue',
        'marketValue',
      ]);
      expect(debtCsvRows).toHaveLength(6);

      const boutiqueCsvRows = assertValidCsv(BOUTIQUE_PORTFOLIO_CSV, [
        'schemeCode',
        'schemeName',
        'amcName',
        'planType',
        'category',
        'costValue',
        'marketValue',
      ]);
      expect(boutiqueCsvRows).toHaveLength(2);
    });

    it('enforces Bearer 401/200 contract on /api/cron/sync-holdings', async () => {
      await fetchJson(`${server.url}/api/cron/sync-holdings`, {
        method: 'POST',
        expectedStatus: 401,
        schema: ApiErrorResponseSchema,
      });

      await fetchJson(`${server.url}/api/cron/sync-holdings`, {
        method: 'POST',
        headers: { authorization: 'Bearer invalid-cron-secret' },
        expectedStatus: 401,
        schema: ApiErrorResponseSchema,
      });

      const ok = await fetchJson(`${server.url}/api/cron/sync-holdings?dryRun=1`, {
        method: 'POST',
        headers: { authorization: 'Bearer e2e-contract-cron-secret' },
        expectedStatus: 200,
        schema: CronSyncResponseSchema,
      });
      expect(ok.data.ok).toBe(true);
      expect(ok.data.amcCount).toBe(56);
    });
  });

  describe('5. F9 Repository Constraints (Already Enforced)', () => {
    it('ensures tsconfig.json has no baseUrl, zero InstaLanding brand leaks, and zero lucide-react', async () => {
      const tsconfigPath = path.resolve(REPO_ROOT, 'tsconfig.json');
      const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as {
        compilerOptions?: Record<string, unknown>;
      };
      expect(tsconfig.compilerOptions).toBeDefined();
      expect('baseUrl' in (tsconfig.compilerOptions ?? {})).toBe(false);

      await assertZeroBrandLeak(REPO_ROOT);
      await assertNoLucideIcons(REPO_ROOT);
    });
  });
});

liveDescribe('Live Holdings Coverage, Date Clamping, Boutique URLs & CI Rebase Guard (R1-R4)', () => {
  let server: LiveServerHandle;

  beforeAll(async () => {
    process.env.CRON_SECRET = process.env.CRON_SECRET || 'e2e-live-cron-secret';
    server = await startNextServer({ timeoutMs: 45_000 });
  });

  afterAll(async () => {
    await server?.stop();
  });

  it('verifies R1 56-AMC coverage, 3 refreshed stale snapshots, expanded synced AMCs, and honest gap notes', async () => {
    const apiRes = await fetchJson(`${server.baseUrl}/api/holdings/manifest`, {
      expectedStatus: 200,
      schema: HoldingsManifestSchema,
    });
    const diskManifestPath = path.resolve(REPO_ROOT, 'data/holdings/manifest.json');
    const diskManifest = HoldingsManifestSchema.parse(
      JSON.parse(fs.readFileSync(diskManifestPath, 'utf8')),
    );

    const amcEntries = Object.values(apiRes.data.amcStatuses);
    expect(amcEntries).toHaveLength(56);
    expect(Object.keys(diskManifest.amcStatuses)).toHaveLength(56);

    for (const staleId of ['capitalmind', 'unifi', 'mahindra-manulife']) {
      const entry = apiRes.data.amcStatuses[staleId];
      expect(entry, `Missing stale-refresh AMC ${staleId}`).toBeDefined();
      expect(entry.status).toBe('synced');
      expect(entry.latestDisclosureDate).not.toBeNull();
      expect((entry.latestDisclosureDate ?? '') >= '2026-01-01').toBe(true);

      const groupRes = await fetchJson(`${server.baseUrl}/api/holdings/${staleId}`, {
        expectedStatus: 200,
        schema: HoldingsAmcGroupResponseSchema,
      });
      expect(groupRes.data.amcId).toBe(staleId);
      expect(groupRes.data.schemes.length).toBeGreaterThan(0);
      expect(groupRes.data.schemes[0]?.holdings.length).toBeGreaterThan(0);
    }

    const syncedEntries = amcEntries.filter((e) => e.status === 'synced');
    expect(syncedEntries.length).toBeGreaterThan(32);

    const manualEntries = amcEntries.filter((e) => e.status === 'manual_upload_needed');
    for (const entry of manualEntries) {
      expect(
        entry.notes.trim().length,
        `Manual AMC ${entry.amcId} must include evidence notes`,
      ).toBeGreaterThan(0);
      expect(
        entry.sourceUrl.startsWith('https://'),
        `Manual AMC ${entry.amcId} must retain an https:// official portal URL`,
      ).toBe(true);
      expect(AMFI_FALLBACK_URL_RE.test(entry.sourceUrl)).toBe(false);
    }

    // All 24 previously manual_upload_needed AMCs from R1; fair to R1 if strictly CAPTCHA/WAF/zero-holdings AMCs stay manual_upload_needed
    const baselineNonSyncedCandidates = [
      'bandhan',
      'pgim-india',
      'union',
      'navi',
      'taurus',
      'the-wealth-company',
      'jm-financial',
      'abakkus',
      'invesco',
      'whiteoak-capital',
      'canara-robeco',
      'hsbc',
      'nj',
      'samco',
      'alphagrep',
      'helios',
      'jio-blackrock',
      'choice',
      'carnelian',
      'angel-one',
      'il-fs-idf',
      'ask',
      'lakshya',
      'monarch',
    ];
    const newlySyncedSample = syncedEntries
      .filter((e) => baselineNonSyncedCandidates.includes(e.amcId))
      .slice(0, 5);
    expect(newlySyncedSample.length).toBeGreaterThan(0);

    for (const amc of newlySyncedSample) {
      const groupRes = await fetchJson(`${server.baseUrl}/api/holdings/${amc.amcId}`, {
        expectedStatus: 200,
        schema: HoldingsAmcGroupResponseSchema,
      });
      expect(groupRes.data.schemes.length).toBeGreaterThan(0);
      expect(groupRes.data.schemes[0]?.holdings.length).toBeGreaterThan(0);
    }
  });

  it('verifies R2 future-date clamping on zerodha-case, 152327, and every manifest date', async () => {
    const manifestPath = path.resolve(REPO_ROOT, 'data/holdings/manifest.json');
    const manifest = HoldingsManifestSchema.parse(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
    );

    const zerodhaStatus = manifest.amcStatuses['zerodha-case'];
    expect(zerodhaStatus).toBeDefined();
    expect(zerodhaStatus.latestDisclosureDate).not.toBeNull();
    expect(isValidNonFutureIsoDate(zerodhaStatus.latestDisclosureDate ?? '')).toBe(true);
    expect(zerodhaStatus.latestDisclosureDate).not.toBe('2037-07-24');

    const zerodhaGroup = await fetchJson(`${server.baseUrl}/api/holdings/zerodha-case`, {
      expectedStatus: 200,
      schema: HoldingsAmcGroupResponseSchema,
    });
    expect(isValidNonFutureIsoDate(zerodhaGroup.data.disclosureDate)).toBe(true);
    for (const scheme of zerodhaGroup.data.schemes) {
      expect(isValidNonFutureIsoDate(scheme.disclosureDate)).toBe(true);
    }

    const scheme152327 = await fetchJson(`${server.baseUrl}/api/holdings/152327`, {
      expectedStatus: 200,
      schema: FundHoldingsDocumentSchema,
    });
    expect(isValidNonFutureIsoDate(scheme152327.data.disclosureDate)).toBe(true);
    expect(scheme152327.data.disclosureDate).not.toBe('2037-07-24');

    for (const entry of Object.values(manifest.amcStatuses)) {
      if (entry.latestDisclosureDate !== null) {
        expect(
          isValidNonFutureIsoDate(entry.latestDisclosureDate),
          `Future/invalid latestDisclosureDate ${entry.latestDisclosureDate} on ${entry.amcId}`,
        ).toBe(true);
      }
    }

    for (const [code, idxEntry] of Object.entries(manifest.schemeIndex)) {
      expect(
        isValidNonFutureIsoDate(idxEntry.disclosureDate),
        `Future/invalid schemeIndex disclosureDate ${idxEntry.disclosureDate} on ${code}`,
      ).toBe(true);
    }
  });

  it('verifies R2 official portal URLs for all 8 boutique AMCs in manifest, adapters.ts, and amcDirectory.ts', async () => {
    const manifestPath = path.resolve(REPO_ROOT, 'data/holdings/manifest.json');
    const manifest = HoldingsManifestSchema.parse(
      JSON.parse(fs.readFileSync(manifestPath, 'utf8')),
    );

    const { AMC_DISCLOSURE_ADAPTERS } = await import('@/lib/ingestion/adapters');
    const { AMC_AND_SIF_DIRECTORY } = await import('@/lib/mf/amcDirectory');

    for (const boutiqueId of BOUTIQUE_AMC_IDS) {
      const manifestEntry = manifest.amcStatuses[boutiqueId];
      expect(manifestEntry, `Missing ${boutiqueId} in manifest.json`).toBeDefined();
      expect(manifestEntry.sourceUrl.startsWith('https://')).toBe(true);
      expect(AMFI_FALLBACK_URL_RE.test(manifestEntry.sourceUrl)).toBe(false);

      const adapter = AMC_DISCLOSURE_ADAPTERS[boutiqueId];
      expect(adapter, `Missing ${boutiqueId} in AMC_DISCLOSURE_ADAPTERS`).toBeDefined();
      expect(adapter.sourceUrl.startsWith('https://')).toBe(true);
      expect(AMFI_FALLBACK_URL_RE.test(adapter.sourceUrl)).toBe(false);
    }

    const mfEntries = AMC_AND_SIF_DIRECTORY.filter((e) => e.segment === 'MF');
    for (const boutiqueId of BOUTIQUE_AMC_IDS) {
      const matched = mfEntries.find(
        (e) => amcNameToId(e.shortName) === boutiqueId || e.id.startsWith(boutiqueId),
      );
      expect(matched, `Missing ${boutiqueId} in AMC_AND_SIF_DIRECTORY`).toBeDefined();
      expect(matched?.disclosuresUrl.startsWith('https://')).toBe(true);
      expect(AMFI_FALLBACK_URL_RE.test(matched?.disclosuresUrl ?? '')).toBe(false);
    }
  });

  it('verifies R3 CI workflow runs git pull --rebase before git push', () => {
    const workflowPath = path.resolve(REPO_ROOT, '.github/workflows/sync-holdings.yml');
    const yml = fs.readFileSync(workflowPath, 'utf8');
    const pullIdx = yml.indexOf('git pull --rebase');
    const pushIdx = yml.indexOf('git push');
    expect(pullIdx).toBeGreaterThan(-1);
    expect(pushIdx).toBeGreaterThan(pullIdx);
  });

  it('verifies R4 live debt/liquid/gilt scheme data schemas and Debt/Sovereign/TREPS holdings', async () => {
    const manifestRes = await fetchJson(`${server.baseUrl}/api/holdings/manifest`, {
      expectedStatus: 200,
      schema: HoldingsManifestSchema,
    });

    const candidateCodes = [119092, 119824, 119099, 120256].filter((code) =>
      Boolean(manifestRes.data.schemeIndex[String(code)]),
    );

    const dynamicDebtCodes = Object.values(manifestRes.data.schemeIndex)
      .filter((s) => s.equityPct < 5 && s.holdingCount >= 5)
      .slice(0, 4)
      .map((s) => s.schemeCode);

    const codesToCheck = Array.from(new Set([...candidateCodes, ...dynamicDebtCodes]));
    expect(codesToCheck.length).toBeGreaterThan(0);

    for (const code of codesToCheck) {
      const docRes = await fetchJson(`${server.baseUrl}/api/holdings/${code}`, {
        expectedStatus: 200,
        schema: FundHoldingsDocumentSchema,
      });
      const hasDebtOrTreps = docRes.data.holdings.some(
        (h) => h.marketCap === 'Debt / Sovereign' || h.marketCap === 'Cash / TREPS',
      );
      expect(hasDebtOrTreps, `Expected Debt / Sovereign or Cash / TREPS in ${code}`).toBe(true);
    }

    // R4 repository & CSS constraints verification
    const tsconfig = JSON.parse(
      fs.readFileSync(path.resolve(REPO_ROOT, 'tsconfig.json'), 'utf8'),
    ) as { compilerOptions?: Record<string, unknown> };
    expect('baseUrl' in (tsconfig.compilerOptions ?? {})).toBe(false);
    await assertNoLucideIcons(REPO_ROOT);
    await assertZeroBrandLeak(REPO_ROOT);
    const globalsCss = fs.readFileSync(
      path.resolve(REPO_ROOT, 'src/app/globals.css'),
      'utf8',
    );
    expect(globalsCss).toMatch(/\.artha-/);
  });
});
