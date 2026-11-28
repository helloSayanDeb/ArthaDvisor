import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  AMFI_56_AMCS,
  buildAmfiNavAll6ColFixture,
  buildAmfiNavAll8ColFixture,
} from './fixtures/amfi';
import {
  CAMS_DETAILED_CAS,
  CORRUPT_NON_PDF_BYTES,
  KFINTECH_SUMMARY_CAS,
} from './fixtures/cas';
import {
  buildDecimalScaledHoldingsXlsxBuffer,
  buildOverweightHoldingsXlsxBuffer,
  buildUnderweightHoldingsXlsxBuffer,
  buildValidHoldingsXlsxBuffer,
  HOLDINGS_CLOUDFLARE_HTML_BUFFER,
  HOLDINGS_MANIFEST_56_AMCS,
  HOLDINGS_PDF_BUFFER,
  HOLDINGS_STALE_DATE_DOC,
} from './fixtures/holdings';
import {
  MFAPI_BENCHMARK_120716,
  MFAPI_FLAT_NAV,
  MFAPI_INVALID_999999999_UPSTREAM,
  MFAPI_PEER_118989,
  MFAPI_SHORT_OVERLAP,
  MFAPI_VALID_122639,
  MFAPI_YOUNG_SCHEME,
  toMfapiRawPayload,
} from './fixtures/mfapi';
import {
  INVALID_PORTFOLIO_CSV,
  INVALID_PORTFOLIO_JSON,
  OVERLAPPING_PORTFOLIO_ITEMS,
  RETIREE_SWP_SCENARIO,
  SALARIED_GOAL_SCENARIO,
  VALID_PORTFOLIO_CSV,
  VALID_PORTFOLIO_JSON,
} from './fixtures/portfolios';
import {
  assertNoHorizontalOverflow,
  assertNoLucideIcons,
  assertPrintHidesNoPrint,
  assertReducedMotionApplied,
  assertTouchTargetsMin44px,
  assertValidCsv,
  assertZeroBrandLeak,
} from './harness/assertions';
import { launchBrowser, type BrowserDriver } from './harness/browserDriver';
import {
  startContractServer,
  type ContractServerHandle,
} from './harness/contractServer';
import { fetchJson } from './harness/httpClient';
import {
  getE2eMode,
  isLiveMode,
  liveIt,
  resolveTargetBaseUrl,
  startNextServer,
} from './harness/mode';
import {
  AmfiCategoriesResponseSchema,
  ApiErrorResponseSchema,
  CronSyncResponseSchema,
  DiversificationSimInputSchema,
  ElssInputSchema,
  FundHoldingsDocumentSchema,
  GoalPlanInputSchema,
  HoldingsLookupResponseSchema,
  HoldingsManifestSchema,
  MfNavSeriesResponseSchema,
  MfSearchResponseSchema,
  ParsedCasResultSchema,
  SipInputSchema,
} from './harness/schemas';

pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
  path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs')
).href;

const STANDARD_FONT_DATA_URL = `${pathToFileURL(
  path.resolve('node_modules/pdfjs-dist/standard_fonts')
).href}/`;

async function extractPdfTextWithPassword(
  bytes: Uint8Array,
  password?: string
): Promise<string> {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
  });

  const doc = await loadingTask.promise;
  try {
    const chunks: string[] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      const line = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ');
      chunks.push(line);
    }
    return chunks.join('\n');
  } finally {
    await doc.destroy();
  }
}

describe('E2E-M1 Smoke Suite', () => {
  let server: ContractServerHandle;
  let browser: BrowserDriver;

  beforeAll(async () => {
    server = await startContractServer();
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  describe('1. Contract Server & Zod Schema Round-Trip', () => {
    it('serves /api/mf/search with schema validation and rejects invalid q with 400', async () => {
      const okRes = await fetchJson(`${server.url}/api/mf/search?q=Parag&plan=direct`, {
        expectedStatus: 200,
        schema: MfSearchResponseSchema,
      });
      expect(okRes.data.results.some((r) => r.schemeCode === 122639)).toBe(true);

      const errRes = await fetchJson(`${server.url}/api/mf/search?q=a`, {
        expectedStatus: 400,
        schema: ApiErrorResponseSchema,
      });
      expect(errRes.data.error.length).toBeGreaterThan(0);
    });

    it('serves /api/mf/[code] 200 for valid codes, 404 for 999999999, 400 for non-numeric', async () => {
      const valid = await fetchJson(`${server.url}/api/mf/122639`, {
        expectedStatus: 200,
        schema: MfNavSeriesResponseSchema,
      });
      expect(valid.data.navSeries.length).toBeGreaterThanOrEqual(1300);
      expect(valid.data.meta.scheme_code).toBe(122639);

      const notFound = await fetchJson(`${server.url}/api/mf/999999999`, {
        expectedStatus: 404,
        schema: ApiErrorResponseSchema,
      });
      expect(notFound.status).toBe(404);

      const badRequest = await fetchJson(`${server.url}/api/mf/not-a-code`, {
        expectedStatus: 400,
        schema: ApiErrorResponseSchema,
      });
      expect(badRequest.status).toBe(400);
    });

    it('serves /api/mf/categories and /api/holdings/manifest spanning all 56 AMCs', async () => {
      const categoriesRes = await fetchJson(`${server.url}/api/mf/categories`, {
        expectedStatus: 200,
        schema: AmfiCategoriesResponseSchema,
      });
      const distinctAmcs = new Set(
        Object.values(categoriesRes.data.schemesByCategory)
          .flat()
          .map((s) => s.amcName)
      );
      expect(distinctAmcs.size).toBe(56);

      const manifestRes = await fetchJson(`${server.url}/api/holdings/manifest`, {
        expectedStatus: 200,
        schema: HoldingsManifestSchema,
      });
      expect(Object.keys(manifestRes.data.amcStatuses)).toHaveLength(56);

      const schemeDocRes = await fetchJson(`${server.url}/api/holdings/122639`, {
        expectedStatus: 200,
        schema: HoldingsLookupResponseSchema,
      });
      expect('schemeCode' in schemeDocRes.data && schemeDocRes.data.schemeCode).toBe(122639);

      const amcGroupRes = await fetchJson(`${server.url}/api/holdings/ppfas`, {
        expectedStatus: 200,
        schema: HoldingsLookupResponseSchema,
      });
      expect('amcId' in amcGroupRes.data && amcGroupRes.data.amcId).toBe('ppfas');

      await fetchJson(`${server.url}/api/holdings/unknown-amc-999`, {
        expectedStatus: 404,
        schema: ApiErrorResponseSchema,
      });
    });

    it('enforces constant-time Bearer auth on /api/cron/sync-holdings', async () => {
      await fetchJson(`${server.url}/api/cron/sync-holdings`, {
        method: 'POST',
        expectedStatus: 401,
        schema: ApiErrorResponseSchema,
      });

      await fetchJson(`${server.url}/api/cron/sync-holdings`, {
        method: 'POST',
        headers: { authorization: 'Bearer wrong-secret' },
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

  describe('2. CDP Browser Driver Smoke (Secure Context, 375px, Reduced Motion, Print, Cmd+K)', () => {
    it('loads /xray and / over http://127.0.0.1 with crypto.subtle, 44px touch targets, reduced motion, print PDF, and zero errors', async () => {
      const page = await browser.newPage();
      try {
        await page.goto(`${server.url}/xray`);
        expect(page.getConsoleErrors()).toEqual([]);
        expect(page.getPageErrors()).toEqual([]);

        const envCheck = await page.evaluate(() => ({
          hasSubtle: typeof window.crypto?.subtle === 'object',
          hasSessionStorage: typeof window.sessionStorage === 'object',
          hasDisclosureStamp: document.body.innerText.includes('Last updated on 2026-10-31'),
        }));
        expect(envCheck.hasSubtle).toBe(true);
        expect(envCheck.hasSessionStorage).toBe(true);
        expect(envCheck.hasDisclosureStamp).toBe(true);

        await page.setViewport(375, 812, true);
        const width = await page.evaluate(() => window.innerWidth);
        expect(width).toBe(375);

        await assertNoHorizontalOverflow(page);
        await assertTouchTargetsMin44px(page);
        await assertZeroBrandLeak(page);
        await assertNoLucideIcons(page);

        // Verify prefers-reduced-motion survives switching to print media
        await page.setReducedMotion(true);
        await page.setMedia('print');
        const combined = await page.evaluate(() => ({
          reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
          print: window.matchMedia('print').matches,
        }));
        expect(combined.reduced).toBe(true);
        expect(combined.print).toBe(true);
        await page.setMedia('screen');
        await page.setReducedMotion(false);

        await assertReducedMotionApplied(page);
        await assertPrintHidesNoPrint(page);

        await page.pressKey('k', { meta: true });
        const openedByMeta = await page.evaluate(
          () => document.getElementById('artha-cmd-palette')?.getAttribute('data-open')
        );
        expect(openedByMeta).toBe('true');

        await page.pressKey('k', { ctrl: true });
        const closedByCtrl = await page.evaluate(
          () => document.getElementById('artha-cmd-palette')?.getAttribute('data-open')
        );
        expect(closedByCtrl).toBe('false');

        await page.typeSelector('#contract-search-input', 'Parag Parikh');
        const inputVal = await page.evaluate(() => {
          const el = document.getElementById('contract-search-input');
          return el instanceof HTMLInputElement ? el.value : '';
        });
        expect(inputVal).toBe('Parag Parikh');

        await page.clickSelector('#cmd-trigger');
        const openedByClick = await page.evaluate(
          () => document.getElementById('artha-cmd-palette')?.getAttribute('data-open')
        );
        expect(openedByClick).toBe('true');

        const pdfBuffer = await page.printToPdf();
        expect(pdfBuffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');

        await page.goto(`${server.url}/`);
        await assertNoHorizontalOverflow(page);
        await assertZeroBrandLeak(page);
        await assertNoLucideIcons(page);
        expect(page.getConsoleErrors()).toEqual([]);
        expect(page.getPageErrors()).toEqual([]);
      } finally {
        await page.close();
      }
    });
  });

  describe('3. Encrypted CAS PDF & pdfjs-dist Verification', () => {
    it('verifies public/pdf.worker.min.mjs exists (> 1 MB) and decrypts CAMS & KFintech CAS fixtures', async () => {
      const workerPath = path.resolve(process.cwd(), 'public/pdf.worker.min.mjs');
      expect(fs.existsSync(workerPath)).toBe(true);
      expect(fs.statSync(workerPath).size).toBeGreaterThan(1_000_000);

      // Missing password -> NEED_PASSWORD (1)
      let missingCode: number | undefined;
      try {
        await extractPdfTextWithPassword(CAMS_DETAILED_CAS.bytes);
      } catch (err) {
        missingCode = (err as { code?: number }).code;
      }
      expect(missingCode).toBe(pdfjs.PasswordResponses.NEED_PASSWORD);

      // Wrong password -> INCORRECT_PASSWORD (2)
      let wrongCode: number | undefined;
      try {
        await extractPdfTextWithPassword(CAMS_DETAILED_CAS.bytes, 'WRONGPASS9');
      } catch (err) {
        wrongCode = (err as { code?: number }).code;
      }
      expect(wrongCode).toBe(pdfjs.PasswordResponses.INCORRECT_PASSWORD);

      // Correct password -> full CAMS text extracted
      const camsText = await extractPdfTextWithPassword(
        CAMS_DETAILED_CAS.bytes,
        CAMS_DETAILED_CAS.password
      );
      for (const snippet of CAMS_DETAILED_CAS.expectedSnippets) {
        expect(camsText).toContain(snippet);
      }

      // KFintech Summary CAS fixture decryption
      const kfinText = await extractPdfTextWithPassword(
        KFINTECH_SUMMARY_CAS.bytes,
        KFINTECH_SUMMARY_CAS.password
      );
      for (const snippet of KFINTECH_SUMMARY_CAS.expectedSnippets) {
        expect(kfinText).toContain(snippet);
      }

      // Corrupt non-PDF bytes reject cleanly
      await expect(extractPdfTextWithPassword(CORRUPT_NON_PDF_BYTES)).rejects.toThrow();
    });
  });

  describe('4. Holdings XLSX, AMFI 56-AMC, MFAPI & Portfolio Fixture Integrity', () => {
    it('round-trips valid, decimal-scaled, underweight (<97%), and overweight (>103%) XLSX fixtures', () => {
      const sumWeights = (buf: Buffer): number => {
        const wb = XLSX.read(buf, { type: 'buffer' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
        return rows.reduce((acc, row) => acc + Number(row['Weight (%)'] ?? 0), 0);
      };

      expect(sumWeights(buildValidHoldingsXlsxBuffer())).toBeCloseTo(100, 2);
      expect(sumWeights(buildDecimalScaledHoldingsXlsxBuffer())).toBeCloseTo(1, 3);
      expect(sumWeights(buildUnderweightHoldingsXlsxBuffer())).toBeLessThan(97);
      expect(sumWeights(buildOverweightHoldingsXlsxBuffer())).toBeGreaterThan(103);

      expect(HOLDINGS_PDF_BUFFER.subarray(0, 5).toString('ascii')).toBe('%PDF-');
      expect(HOLDINGS_CLOUDFLARE_HTML_BUFFER.toString('utf8')).toContain('Cloudflare');
      expect(FundHoldingsDocumentSchema.parse(HOLDINGS_STALE_DATE_DOC).disclosureDate).toBe(
        '2025-01-31'
      );
      expect(
        Object.keys(HoldingsManifestSchema.parse(HOLDINGS_MANIFEST_56_AMCS).amcStatuses)
      ).toHaveLength(56);
    });

    it('validates 8-column and 6-column AMFI NAVAll fixtures across 56 distinct AMCs and CSV/JSON/scenario contracts', () => {
      expect(new Set(AMFI_56_AMCS).size).toBe(56);

      const nav8 = buildAmfiNavAll8ColFixture();
      const lines8 = nav8.split('\n');
      expect(lines8[0].split(';')).toHaveLength(8);
      expect(nav8).toContain(';N.A.;');
      for (const amc of AMFI_56_AMCS) {
        expect(nav8).toContain(amc);
      }

      const nav6 = buildAmfiNavAll6ColFixture();
      expect(nav6.split('\n')[0].split(';')).toHaveLength(6);

      // MFAPI fixture checks
      expect(MFAPI_VALID_122639.navSeries.length).toBeGreaterThanOrEqual(1300);
      expect(MFAPI_BENCHMARK_120716.navSeries.length).toBeGreaterThanOrEqual(1300);
      expect(MFAPI_PEER_118989.navSeries.length).toBeGreaterThanOrEqual(1300);
      expect(MFAPI_YOUNG_SCHEME.navSeries.length).toBeLessThan(500);
      expect(MFAPI_SHORT_OVERLAP.navSeries.length).toBeLessThan(12);
      expect(new Set(MFAPI_FLAT_NAV.navSeries.map((p) => p.nav)).size).toBe(1);
      expect(MFAPI_INVALID_999999999_UPSTREAM.meta.scheme_code).toBe(0);
      expect(toMfapiRawPayload(MFAPI_VALID_122639).data[0]?.date).toBe(
        MFAPI_VALID_122639.navSeries[MFAPI_VALID_122639.navSeries.length - 1]?.rawDate
      );

      // RFC-4180 CSV & JSON / Scenario validation
      const csvRows = assertValidCsv(VALID_PORTFOLIO_CSV, [
        'schemeCode',
        'schemeName',
        'folioNumber',
        'isin',
        'amcName',
        'planType',
        'category',
        'units',
        'nav',
        'navDate',
        'costValue',
        'marketValue',
      ]);
      expect(csvRows).toHaveLength(4);
      expect(() => assertValidCsv(INVALID_PORTFOLIO_CSV)).toThrow();

      expect(ParsedCasResultSchema.parse(JSON.parse(VALID_PORTFOLIO_JSON)).holdings).toHaveLength(
        OVERLAPPING_PORTFOLIO_ITEMS.length
      );
      expect(() => JSON.parse(INVALID_PORTFOLIO_JSON)).toThrow();
      expect(DiversificationSimInputSchema.parse(RETIREE_SWP_SCENARIO).buckets).toHaveLength(4);
      expect(SipInputSchema.parse(SALARIED_GOAL_SCENARIO.sip).years).toBe(15);
      expect(GoalPlanInputSchema.parse(SALARIED_GOAL_SCENARIO.goal).years).toBe(12);
      expect(ElssInputSchema.parse(SALARIED_GOAL_SCENARIO.elss).annualInvestment).toBe(150_000);
    });
  });

  describe('5. Dual-Mode Honesty Gate & Repo Hygiene', () => {
    it('reports contract mode by default and resolves contract server base URL', () => {
      if (!process.env.E2E_MODE) {
        expect(getE2eMode()).toBe('contract');
        expect(isLiveMode()).toBe(false);
        expect(resolveTargetBaseUrl(server.url)).toBe(server.url);
      }
    });

    it('enforces zero InstaLanding leak and zero lucide-react across repo source', async () => {
      await assertZeroBrandLeak(process.cwd());
      await assertNoLucideIcons(process.cwd());
    });

    liveIt('verifies live Next.js app root route responds HTTP 200', async () => {
      const autoLive =
        process.env.E2E_AUTO_START === '1' && !process.env.E2E_BASE_URL?.trim()
          ? await startNextServer()
          : null;
      try {
        const targetUrl = autoLive ? autoLive.baseUrl : resolveTargetBaseUrl(server.url);
        const res = await fetch(`${targetUrl}/`);
        expect(res.status).toBe(200);
      } finally {
        await autoLive?.stop();
      }
    }, 60_000);
  });
});
