import { unzipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  classifyCreditQualityTier,
  classifyDebtInstrumentType,
  computeDebtXRayBreakdown,
  isEquityFalsePositive,
  isGenuineDebtOrCashHolding,
} from '@/features/portfolio-xray/helpers/debtXRay';
import { computePortfolioXRayBreakdown } from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import {
  parsePortfolioCsv,
  parsePortfolioJson,
} from '@/features/portfolio-xray/helpers/portfolioImportExport';
import { buildCsvString } from '@/lib/exportCsv';
import {
  detectPayloadKind,
  extractDisclosuresFromAnyPayload,
} from '@/lib/ingestion/disclosureFileExtractor';
import { auditPortfolioXRay } from '@/lib/verification/portfolioAuditor';
import type { PortfolioHoldingItem } from '@/types/portfolio';
import {
  BOUTIQUE_PORTFOLIO_CSV,
  buildCorruptHtmlUploadBuffer,
  buildDebtHoldingsXlsxBuffer,
  buildDebtHoldingsZipBuffer,
  DEBT_PORTFOLIO_CSV,
  HOLDINGS_DOC_119062_HYBRID,
  HOLDINGS_DOC_119092_MONEY_MARKET,
  HOLDINGS_DOC_119099_GILT,
  HOLDINGS_DOC_119824_CREDIT,
  HOLDINGS_DOC_120256_BANKING_PSU,
  HOLDINGS_DOC_152327_ZERODHA_CLAMPED,
  HOLDINGS_DOC_153403_TREPS_ONLY,
  HOLDINGS_DOC_EQUITY_FALSE_POSITIVES,
  HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF,
} from './fixtures/holdings';
import {
  assertNoHorizontalOverflow,
  assertNoLucideIcons,
  assertPrintHidesNoPrint,
  assertTouchTargetsMin44px,
  assertValidCsv,
  assertZeroBrandLeak,
} from './harness/assertions';
import {
  launchBrowser,
  type BrowserDriver,
  type BrowserPage,
} from './harness/browserDriver';
import {
  startContractServer,
  type ContractServerHandle,
} from './harness/contractServer';
import { liveDescribe, startNextServer, type LiveServerHandle } from './harness/mode';
import { EncryptedVaultEnvelopeSchema } from './harness/schemas';

const AMFI_FALLBACK_URL_RE = /amfiindia\.com\/research-information/i;

const REGULAR_HYGIENE_JSON = JSON.stringify({
  investorName: 'Artha Hygiene Investor',
  statementPeriod: '2026-10-01 to 2026-10-31',
  holdings: [
    {
      schemeCode: 122640,
      schemeName: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
      amcName: 'PPFAS Mutual Fund',
      planType: 'Regular',
      category: 'Equity Scheme - Flexi Cap Fund',
      costValue: 180000,
      marketValue: 220000,
    },
    {
      schemeCode: 118989,
      schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
      amcName: 'HDFC Mutual Fund',
      planType: 'Direct',
      category: 'Equity Scheme - Flexi Cap Fund',
      costValue: 150000,
      marketValue: 190000,
    },
  ],
});

async function waitUntil<T>(
  fn: () => Promise<T | null | undefined | false> | T | null | undefined | false,
  timeoutMs = 5_000,
  intervalMs = 100,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await fn();
    if (val) return val;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  const finalVal = await fn();
  if (finalVal) return finalVal;
  throw new Error(`waitUntil timed out after ${timeoutMs}ms`);
}

async function clickButtonByText(
  page: BrowserPage,
  matcher: string,
  selector = 'button',
): Promise<boolean> {
  return page.evaluate(
    (sel: string, needle: string) => {
      const btn = Array.from(document.querySelectorAll(sel)).find((el) =>
        el.textContent?.toLowerCase().includes(needle.toLowerCase()),
      );
      if (!(btn instanceof HTMLElement)) return false;
      btn.click();
      return true;
    },
    selector,
    matcher,
  );
}

async function clickExactUnlockButton(page: BrowserPage): Promise<boolean> {
  return page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(
      (el) => el.textContent?.trim() === 'Unlock',
    );
    if (!(btn instanceof HTMLElement)) return false;
    btn.click();
    return true;
  });
}

async function importPayloadInXray(page: BrowserPage, payloadText: string): Promise<void> {
  const tabClicked = await clickButtonByText(
    page,
    '3. CSV / JSON Import',
    'button[role="tab"]',
  );
  expect(tabClicked).toBe(true);
  await waitUntil(() =>
    page.evaluate(() =>
      Boolean(document.querySelector('textarea[aria-label="Paste CSV or JSON portfolio rows"]')),
    ),
  );

  await page.typeSelector(
    'textarea[aria-label="Paste CSV or JSON portfolio rows"]',
    payloadText,
  );
  await waitUntil(() =>
    page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Load Imported Portfolio'),
      );
      return btn instanceof HTMLButtonElement && !btn.disabled;
    }),
  );

  const loadClicked = await clickButtonByText(page, 'Load Imported Portfolio');
  expect(loadClicked).toBe(true);
}

async function injectFileIntoInput(
  page: BrowserPage,
  selector: string,
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<boolean> {
  const b64 = buffer.toString('base64');
  return page.evaluate(
    (sel: string, fileB64: string, name: string, mime: string) => {
      const input = document.querySelector(sel);
      if (!(input instanceof HTMLInputElement)) return false;
      const bin = atob(fileB64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      const file = new File([bytes], name, { type: mime });
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    selector,
    b64,
    filename,
    mimeType,
  );
}

async function switchToDebtTab(page: BrowserPage): Promise<void> {
  const clicked = await page.evaluate(() => {
    const tabs = Array.from(document.querySelectorAll('button[role="tab"]'));
    const debtTab = tabs.find((t) => /debt\s*&\s*credit\s*quality/i.test(t.textContent ?? ''));
    if (!(debtTab instanceof HTMLElement)) return false;
    debtTab.click();
    return true;
  });
  expect(clicked).toBe(true);
  await waitUntil(() =>
    page.evaluate(() =>
      /DEBT & CASH SLEEVE|No fixed-income, sovereign, or money-market holdings/i.test(
        document.body.innerText,
      ),
    ),
  );
}

interface RenderedDebtSnapshot {
  hasArthaClasses: boolean;
  hasNaN: boolean;
  hasUndefined: boolean;
  highGradePct: number | null;
  sovereignPct: number | null;
  aaPlusPct: number | null;
  belowAaPlusPct: number | null;
  cpPct: number | null;
  cdPct: number | null;
  trepsPct: number | null;
  tableRows: Array<{
    instrumentCell: string;
    instrumentType: string;
    creditTier: string;
    rawRating: string;
    debtWeightPct: number;
  }>;
}

async function readRenderedDebtSnapshot(page: BrowserPage): Promise<RenderedDebtSnapshot> {
  return page.evaluate(() => {
    const body = document.body.innerText;
    const parseMatch = (re: RegExp): number | null => {
      const m = re.exec(body);
      return m ? Number.parseFloat(m[1]) : null;
    };

    const debtTable = Array.from(document.querySelectorAll('table')).find((tbl) => {
      const headText = tbl.querySelector('thead')?.textContent ?? '';
      return headText.includes('Rating Tier') && headText.includes('Debt %');
    });

    const tableRows = debtTable
      ? Array.from(debtTable.querySelectorAll('tbody tr')).map((tr) => {
          const cells = Array.from(tr.querySelectorAll('td'));
          return {
            instrumentCell: cells[0]?.textContent?.trim() ?? '',
            instrumentType: cells[1]?.textContent?.trim() ?? '',
            creditTier: cells[2]?.textContent?.trim() ?? '',
            rawRating: cells[3]?.textContent?.trim() ?? '',
            debtWeightPct: Number.parseFloat((cells[5]?.textContent ?? '').replace('%', '')),
          };
        })
      : [];

    return {
      hasArthaClasses: document.querySelectorAll('[class*="artha-"]').length > 0,
      hasNaN: /\bNaN\b/.test(body),
      hasUndefined: /\bundefined\b/.test(body),
      highGradePct: parseMatch(/SOVEREIGN \+ AAA \+ A1\+ \+ CASH\s+([\d.]+)%/i),
      sovereignPct: parseMatch(/Sovereign G-Sec\/SDL\/T-Bill:\s*([\d.]+)%/i),
      aaPlusPct: parseMatch(/SUB-AA\+\s*&\s*UNRATED\s+([\d.]+)%\s*AA\+/i),
      belowAaPlusPct: parseMatch(/AA & Below \/ Unrated:\s*([\d.]+)%/i),
      cpPct: parseMatch(/\bCP\s+([\d.]+)%\s*·/i),
      cdPct: parseMatch(/·\s*CD\s+([\d.]+)%/i),
      trepsPct: parseMatch(/TREPS \/ Repo \/ Cash:\s*([\d.]+)%/i),
      tableRows,
    };
  });
}

interface ChartDataTableRow {
  label: string;
  pctText: string;
  pctValue: number;
}

async function readBlueprintChartDataTable(
  page: BrowserPage,
  chartTitle: string,
): Promise<ChartDataTableRow[]> {
  const toggleClicked = await page.evaluate((title: string) => {
    const cards = Array.from(document.querySelectorAll('.artha-sheet'));
    const card = cards.find((el) => el.querySelector('h3')?.textContent?.trim() === title);
    if (!card) return false;
    const btn = Array.from(card.querySelectorAll('button')).find((b) => {
      const txt = b.textContent?.trim();
      return txt === 'Data Table' || txt === 'Show Chart';
    });
    if (!(btn instanceof HTMLElement)) return false;
    if (btn.getAttribute('aria-pressed') !== 'true') {
      btn.click();
    }
    return true;
  }, chartTitle);
  expect(toggleClicked).toBe(true);

  const rows = await waitUntil(
    () =>
      page.evaluate((title: string) => {
        const cards = Array.from(document.querySelectorAll('.artha-sheet'));
        const card = cards.find((el) => el.querySelector('h3')?.textContent?.trim() === title);
        if (!card) return null;
        const btn = Array.from(card.querySelectorAll('button')).find(
          (b) => b.getAttribute('aria-pressed') === 'true' && b.textContent?.trim() === 'Show Chart',
        );
        const tbl = card.querySelector('table');
        if (!btn || !(tbl instanceof HTMLTableElement)) return null;
        const wrapper = tbl.parentElement;
        if (!wrapper || wrapper.classList.contains('hidden')) return null;

        const trs = Array.from(tbl.querySelectorAll('tbody tr'));
        if (trs.length === 0) return null;

        return trs.map((tr) => {
          const cells = Array.from(tr.querySelectorAll('td'));
          const label = cells[0]?.textContent?.trim() ?? '';
          const pctText = cells[1]?.textContent?.trim() ?? '';
          return {
            label,
            pctText,
            pctValue: Number.parseFloat(pctText.replace('%', '')),
          };
        });
      }, chartTitle),
    5_000,
  );

  // Restore chart view so responsive SVG layout is also exercised in subsequent checks
  await page.evaluate((title: string) => {
    const cards = Array.from(document.querySelectorAll('.artha-sheet'));
    const card = cards.find((el) => el.querySelector('h3')?.textContent?.trim() === title);
    const btn = card
      ? Array.from(card.querySelectorAll('button')).find(
          (b) => b.getAttribute('aria-pressed') === 'true' && b.textContent?.trim() === 'Show Chart',
        )
      : null;
    if (btn instanceof HTMLElement) btn.click();
  }, chartTitle);

  await waitUntil(
    () =>
      page.evaluate((title: string) => {
        const cards = Array.from(document.querySelectorAll('.artha-sheet'));
        const card = cards.find((el) => el.querySelector('h3')?.textContent?.trim() === title);
        if (!card) return false;
        return Boolean(
          Array.from(card.querySelectorAll('button')).find(
            (b) =>
              b.getAttribute('aria-pressed') === 'false' && b.textContent?.trim() === 'Data Table',
          ),
        );
      }, chartTitle),
    5_000,
  );

  return rows;
}

function makeContractHolding(
  schemeCode: number,
  schemeName: string,
  marketValue: number,
  planType: 'Direct' | 'Regular' = 'Direct',
): PortfolioHoldingItem {
  return {
    id: `contract-${schemeCode}`,
    folioNumber: 'CONTRACT-01',
    schemeCode,
    isin: null,
    schemeName,
    amcName: 'Contract AMC',
    planType,
    category: 'Mutual Fund',
    units: 1000,
    nav: marketValue / 1000,
    navDate: '2026-10-31',
    costValue: marketValue * 0.9,
    marketValue,
    xirrPct: null,
    transactions: [],
  };
}

describe('E2E Encrypted Vault & Debt Upload Contract Suite', () => {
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

  it('validates EncryptedVaultEnvelopeSchema for unpinned & PIN-protected envelopes and rejects malformed variants', () => {
    const now = Date.now();
    const unpinned = EncryptedVaultEnvelopeSchema.safeParse({
      version: 1,
      algorithm: 'AES-GCM',
      ivBase64: 'YWJjZGVmZ2hpamts',
      ciphertextBase64: 'ZW5jcnlwdGVkLXBheWxvYWQ=',
      pinProtected: false,
      ephemeralJwk: {
        kty: 'oct',
        k: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        alg: 'A256GCM',
        ext: true,
      },
      lastActivityAt: now,
      expiresAt: now + 3_600_000,
    });
    expect(unpinned.success).toBe(true);

    const pinProtected = EncryptedVaultEnvelopeSchema.safeParse({
      version: 1,
      algorithm: 'AES-GCM',
      ivBase64: 'YWJjZGVmZ2hpamts',
      ciphertextBase64: 'ZW5jcnlwdGVkLXBheWxvYWQ=',
      pinProtected: true,
      saltBase64: 'c2FsdC1iYXNlNjQtMTZieXRl',
      lastActivityAt: now,
      expiresAt: now + 3_600_000,
    });
    expect(pinProtected.success).toBe(true);

    expect(
      EncryptedVaultEnvelopeSchema.safeParse({
        version: 2,
        algorithm: 'AES-GCM',
        ivBase64: 'YWJj',
        ciphertextBase64: 'ZGVm',
        pinProtected: false,
        lastActivityAt: now,
        expiresAt: now + 1000,
      }).success,
    ).toBe(false);

    expect(
      EncryptedVaultEnvelopeSchema.safeParse({
        version: 1,
        algorithm: 'AES-CBC',
        ivBase64: 'YWJj',
        ciphertextBase64: 'ZGVm',
        pinProtected: false,
        lastActivityAt: now,
        expiresAt: now + 1000,
      }).success,
    ).toBe(false);

    expect(
      EncryptedVaultEnvelopeSchema.safeParse({
        version: 1,
        algorithm: 'AES-GCM',
        ivBase64: '',
        ciphertextBase64: 'ZGVm',
        pinProtected: false,
        lastActivityAt: now,
        expiresAt: now + 1000,
      }).success,
    ).toBe(false);
  });

  it('performs Web Crypto AES-GCM encrypt/decrypt round-trip with optional disclosureDocs in Chromium sessionStorage', async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`${server.url}/xray`);
      const payloadWithDocs = {
        holdings: [
          {
            id: 'h-119092',
            schemeCode: 119092,
            schemeName: HOLDINGS_DOC_119092_MONEY_MARKET.schemeName,
            marketValue: 162_500,
          },
        ],
        investorName: 'Test Investor',
        statementPeriod: '2026-10-01 to 2026-10-31',
        disclosureDocs: [
          HOLDINGS_DOC_119092_MONEY_MARKET,
          HOLDINGS_DOC_152327_ZERODHA_CLAMPED,
        ],
      };

      const roundTrip = await page.evaluate(async (payloadJson: string) => {
        const toB64 = (bytes: Uint8Array): string => {
          let bin = '';
          for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
          return btoa(bin);
        };
        const fromB64 = (b64: string): Uint8Array => {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          return bytes;
        };

        const key = await window.crypto.subtle.generateKey(
          { name: 'AES-GCM', length: 256 },
          true,
          ['encrypt', 'decrypt'],
        );
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(payloadJson);
        const cipherBuf = await window.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          key,
          encoded,
        );
        const jwk = await window.crypto.subtle.exportKey('jwk', key);
        const now = Date.now();
        const envelope = {
          version: 1 as const,
          algorithm: 'AES-GCM' as const,
          ivBase64: toB64(iv),
          ciphertextBase64: toB64(new Uint8Array(cipherBuf)),
          pinProtected: false,
          ephemeralJwk: jwk,
          lastActivityAt: now,
          expiresAt: now + 6 * 60 * 60 * 1000,
        };
        window.sessionStorage.setItem('ad_portfolio_vault', JSON.stringify(envelope));
        const rawStored = window.sessionStorage.getItem('ad_portfolio_vault') ?? '';
        const parsedEnv = JSON.parse(rawStored) as typeof envelope;

        const importedKey = await window.crypto.subtle.importKey(
          'jwk',
          parsedEnv.ephemeralJwk,
          { name: 'AES-GCM' },
          false,
          ['decrypt'],
        );
        const plainBuf = await window.crypto.subtle.decrypt(
          {
            name: 'AES-GCM',
            iv: fromB64(parsedEnv.ivBase64) as BufferSource,
          },
          importedKey,
          fromB64(parsedEnv.ciphertextBase64) as BufferSource,
        );
        const decryptedText = new TextDecoder().decode(plainBuf);

        // Also test backward-compatible payload without disclosureDocs
        const legacyIv = window.crypto.getRandomValues(new Uint8Array(12));
        const legacyPlain = JSON.stringify({
          holdings: [],
          investorName: null,
          statementPeriod: null,
        });
        const legacyCipher = await window.crypto.subtle.encrypt(
          { name: 'AES-GCM', iv: legacyIv },
          key,
          new TextEncoder().encode(legacyPlain),
        );
        const legacyDecrypted = new TextDecoder().decode(
          await window.crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: legacyIv },
            importedKey,
            legacyCipher,
          ),
        );

        window.sessionStorage.removeItem('ad_portfolio_vault');
        const afterPurge = window.sessionStorage.getItem('ad_portfolio_vault');

        return {
          rawStored,
          decryptedText,
          legacyDecrypted,
          afterPurge,
        };
      }, JSON.stringify(payloadWithDocs));

      const envelope = EncryptedVaultEnvelopeSchema.parse(JSON.parse(roundTrip.rawStored));
      expect(envelope.version).toBe(1);
      expect(envelope.algorithm).toBe('AES-GCM');

      // Zero plaintext leakage in stored ciphertext envelope
      expect(roundTrip.rawStored).not.toContain('Bajaj Finance');
      expect(roundTrip.rawStored).not.toContain('7.18% GOI');
      expect(roundTrip.rawStored).not.toContain('HDFC Money Market');
      expect(roundTrip.rawStored).not.toContain('Test Investor');

      const restored = JSON.parse(roundTrip.decryptedText) as typeof payloadWithDocs;
      expect(restored.disclosureDocs).toHaveLength(2);
      expect(restored.disclosureDocs[0]?.schemeCode).toBe(119092);
      expect(restored.disclosureDocs[1]?.disclosureDate).toBe('2026-10-31');

      const legacy = JSON.parse(roundTrip.legacyDecrypted) as {
        holdings: unknown[];
        disclosureDocs?: unknown[];
      };
      expect(legacy.disclosureDocs).toBeUndefined();
      expect(roundTrip.afterPurge).toBeNull();
      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('verifies .xlsx / .zip extraction via extractDisclosuresFromAnyPayload and rejects corrupt HTML disguise', async () => {
    const validBuf = buildDebtHoldingsXlsxBuffer();
    expect(validBuf.subarray(0, 2).toString('ascii')).toBe('PK');
    const entries = unzipSync(new Uint8Array(validBuf));
    expect(Object.keys(entries)).toContain('[Content_Types].xml');
    expect(Object.keys(entries).some((name) => name.startsWith('xl/'))).toBe(true);

    const wb = XLSX.read(validBuf, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], {
      header: 1,
      defval: '',
    });
    expect(rows.length).toBeGreaterThanOrEqual(9);

    // Real .zip archive extraction contract
    const zipBuf = buildDebtHoldingsZipBuffer();
    expect(detectPayloadKind(zipBuf, 'abakkus-disclosures-2026-10-31.zip')).toBe('zip');
    const extracted = await extractDisclosuresFromAnyPayload(zipBuf, {
      filename: 'abakkus-disclosures-2026-10-31.zip',
    });
    expect(extracted.length).toBe(1);
    expect(extracted[0]?.parsed.verification.passed).toBe(true);
    expect(extracted[0]?.detectedDisclosureDate).toBe('2026-10-31');
    expect(extracted[0]?.parsed.holdings).toHaveLength(6);

    const corruptBuf = buildCorruptHtmlUploadBuffer();
    expect(detectPayloadKind(corruptBuf, 'corrupt-disclosure.xlsx')).toBe('html');
    const corruptExtracted = await extractDisclosuresFromAnyPayload(corruptBuf, {
      filename: 'corrupt-disclosure.xlsx',
    });
    expect(corruptExtracted).toEqual([]);
  });

  it('computes computePortfolioXRayBreakdown & debtXRay accurately across debt, hybrid, equity-false-positive, state-guaranteed, and INF G-Sec ETF fixtures', () => {
    // 1. Multi-fund Debt + Hybrid portfolio
    const multiHoldings: PortfolioHoldingItem[] = [
      makeContractHolding(119092, HOLDINGS_DOC_119092_MONEY_MARKET.schemeName, 100_000),
      makeContractHolding(119824, HOLDINGS_DOC_119824_CREDIT.schemeName, 200_000),
      makeContractHolding(120256, HOLDINGS_DOC_120256_BANKING_PSU.schemeName, 100_000),
      makeContractHolding(119099, HOLDINGS_DOC_119099_GILT.schemeName, 100_000),
      makeContractHolding(119062, HOLDINGS_DOC_119062_HYBRID.schemeName, 100_000),
      makeContractHolding(153403, HOLDINGS_DOC_153403_TREPS_ONLY.schemeName, 50_000),
    ];
    const multiDocs = [
      HOLDINGS_DOC_119092_MONEY_MARKET,
      HOLDINGS_DOC_119824_CREDIT,
      HOLDINGS_DOC_120256_BANKING_PSU,
      HOLDINGS_DOC_119099_GILT,
      HOLDINGS_DOC_119062_HYBRID,
      HOLDINGS_DOC_153403_TREPS_ONLY,
    ];
    const multiBreakdown = computePortfolioXRayBreakdown(multiHoldings, multiDocs);
    expect(multiBreakdown.mappedCount).toBe(6);
    // 100k*100% + 200k*100% + 100k*100% + 100k*100% + 100k*30% + 50k*100% = 580,000
    expect(multiBreakdown.debtXRay.debtSleeveValue).toBeCloseTo(580_000, 2);
    expect(multiBreakdown.debtXRay.sovereignWeightPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.aaPlusPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.belowAaPlusPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.cpWeightPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.cdWeightPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.trepsCashWeightPctOfDebt).toBeGreaterThan(0);
    expect(multiBreakdown.debtXRay.creditQualitySplit.some((t) => t.tier === 'AAA')).toBe(true);
    expect(
      multiBreakdown.debtXRay.creditQualitySplit.some((t) => t.tier === 'A1+ / Short-Term'),
    ).toBe(true);
    // Equity sectorSplit must contain hybrid equity sectors ('Banks', 'IT - Software') and zero debt ratings
    const multiSectors = multiBreakdown.sectorSplit.map((s) => s.sector);
    expect(multiSectors).toContain('Banks');
    expect(multiSectors).toContain('IT - Software');
    expect(multiSectors).not.toContain('CRISIL AAA');
    expect(multiSectors).not.toContain('Sovereign');
    expect(multiSectors).not.toContain('Cash & Equivalents');

    // 2. Equity false-positive guard (INE...01..., US... tagged Debt / Sovereign or Cash / TREPS)
    const fpHolding = makeContractHolding(
      120728,
      HOLDINGS_DOC_EQUITY_FALSE_POSITIVES.schemeName,
      100_000,
    );
    for (const isin of ['INE596F01018', 'INE855R01021', 'US9224751084', 'IN801EO01011']) {
      const row = HOLDINGS_DOC_EQUITY_FALSE_POSITIVES.holdings.find((h) => h.isin === isin)!;
      expect(isEquityFalsePositive(row)).toBe(true);
      expect(isGenuineDebtOrCashHolding(row)).toBe(false);
    }
    const fpBreakdown = computePortfolioXRayBreakdown(
      [fpHolding],
      [HOLDINGS_DOC_EQUITY_FALSE_POSITIVES],
    );
    // Only GSECREPO1179 (4%) + TREP02112026 (6%) = 10% = 10,000 INR in debt sleeve
    expect(fpBreakdown.debtXRay.debtSleeveValue).toBeCloseTo(10_000, 2);
    expect(fpBreakdown.debtXRay.belowAaPlusPctOfDebt).toBe(0);
    expect(
      fpBreakdown.debtXRay.topDebtHoldings.some((d) =>
        ['INE596F01018', 'INE855R01021', 'US9224751084', 'IN801EO01011'].includes(d.isin),
      ),
    ).toBe(false);
    // False positives stay in equity topStocks & sectorSplit
    expect(fpBreakdown.topStocks.some((s) => s.isin === 'INE596F01018')).toBe(true);
    expect(fpBreakdown.topStocks.some((s) => s.isin === 'INE855R01021')).toBe(true);
    expect(fpBreakdown.sectorSplit.some((s) => s.sector === 'Commercial Services & Supplies')).toBe(
      true,
    );

    // 3. State-guaranteed corporate INE bonds vs INF G-Sec/SDL ETFs vs CDMDF / Debt FoF
    const sgHolding = makeContractHolding(
      153442,
      HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.schemeName,
      100_000,
    );
    const uppcl = HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.holdings.find(
      (h) => h.isin === 'INE540P07475',
    )!;
    const unratedStateCorp = HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.holdings.find(
      (h) => h.isin === 'INE540P07999',
    )!;
    const gsecEtf = HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.holdings.find(
      (h) => h.isin === 'INF109KC18O0',
    )!;
    const sdlIndex = HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.holdings.find(
      (h) => h.isin === 'INF174KA1IR9',
    )!;
    const cdmdf = HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF.holdings.find(
      (h) => h.isin === 'INF0RQ622028',
    )!;
    expect(classifyCreditQualityTier(uppcl)).toBe('AA & Below / Unrated');
    expect(classifyDebtInstrumentType(uppcl)).toBe('Corporate Bonds / NCDs');
    expect(classifyCreditQualityTier(unratedStateCorp)).toBe('AA & Below / Unrated');
    expect(classifyCreditQualityTier(gsecEtf)).toBe('Sovereign');
    expect(classifyDebtInstrumentType(gsecEtf)).toBe('Sovereign / G-Sec / SDL / T-Bill');
    expect(classifyCreditQualityTier(sdlIndex)).toBe('Sovereign');
    expect(classifyCreditQualityTier(cdmdf)).toBe('CDMDF / Debt FoF Units');
    expect(classifyDebtInstrumentType(cdmdf)).toBe('CDMDF / Debt FoF');

    const sgSummary = computeDebtXRayBreakdown(
      [{ holding: sgHolding, doc: HOLDINGS_DOC_STATE_GUARANTEED_AND_INF_ETF }],
      100_000,
    );
    expect(sgSummary.sovereignWeightPctOfDebt).toBeCloseTo(40, 2);
    expect(sgSummary.belowAaPlusPctOfDebt).toBeCloseTo(20, 2);
    expect(
      sgSummary.creditQualitySplit.find((c) => c.tier === 'CDMDF / Debt FoF Units')
        ?.weightPctOfDebt,
    ).toBeCloseTo(40, 2);
  });

  it('round-trips parsePortfolioJson -> auditPortfolioXRay (Regular plan drag) -> buildCsvString -> parsePortfolioCsv', () => {
    const parsedJson = parsePortfolioJson(REGULAR_HYGIENE_JSON);
    expect(parsedJson.holdings).toHaveLength(2);
    expect(parsedJson.investorName).toBe('Artha Hygiene Investor');
    expect(parsedJson.holdings[0]?.planType).toBe('Regular');

    const findings = auditPortfolioXRay(parsedJson.holdings, []);
    const regularFinding = findings.find((f) => f.code === 'REGULAR_PLAN_COMMISSION_DRAG');
    expect(regularFinding).toBeDefined();
    expect(regularFinding?.severity).toBe('critical');

    const csv = buildCsvString(
      parsedJson.holdings.map((h) => ({
        schemeCode: h.schemeCode ?? '',
        schemeName: h.schemeName,
        folioNumber: h.folioNumber,
        isin: h.isin ?? '',
        amcName: h.amcName,
        planType: h.planType,
        category: h.category,
        units: h.units,
        nav: h.nav,
        navDate: h.navDate,
        costValue: h.costValue,
        marketValue: h.marketValue,
      })),
    );
    assertValidCsv(csv);
    const reparsedCsv = parsePortfolioCsv(csv);
    expect(reparsedCsv.holdings).toHaveLength(2);
    expect(reparsedCsv.holdings[0]?.schemeCode).toBe(122640);
    expect(reparsedCsv.holdings[0]?.planType).toBe('Regular');
    expect(reparsedCsv.holdings[1]?.marketValue).toBe(190_000);
  });
});

liveDescribe('Live Portfolio X-Ray: Manual Vault Persistence, Debt & Credit X-Ray & Adversarial Flows (R3, R4)', () => {
  let server: LiveServerHandle;
  let browser: BrowserDriver;

  beforeAll(async () => {
    process.env.CRON_SECRET = process.env.CRON_SECRET || 'e2e-live-cron-secret';
    server = await startNextServer({ timeoutMs: 45_000 });
    browser = await launchBrowser();
  });

  afterAll(async () => {
    await browser?.close();
    await server?.stop();
  });

  it('Journey A (R3): persists manual disclosureDocs in AES-GCM vault across PIN lock/unlock and page reload, restores Debt tab, and clears unpinned sessions on reload', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED')),
      );

      await importPayloadInXray(page, BOUTIQUE_PORTFOLIO_CSV);

      // Wait for manifest hydration so Open AMC Portal link renders unconditionally
      const beforeUpload = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const text = document.body.innerText;
          const uploadBtn = Array.from(document.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Upload AMC File'),
          );
          const portalLink = Array.from(document.querySelectorAll('a')).find((a) =>
            a.textContent?.includes('Open AMC Portal'),
          );
          return {
            hasUncachedWarning: text.includes('No cached SEBI disclosure'),
            hasUploadBtn: Boolean(uploadBtn),
            portalHref: portalLink?.getAttribute('href') ?? '',
          };
        });
        return state.hasUncachedWarning && state.hasUploadBtn && state.portalHref.length > 0
          ? state
          : null;
      }, 5_000);

      expect(beforeUpload.hasUncachedWarning).toBe(true);
      expect(beforeUpload.hasUploadBtn).toBe(true);
      expect(beforeUpload.portalHref).toMatch(/^https:\/\//);
      expect(AMFI_FALLBACK_URL_RE.test(beforeUpload.portalHref)).toBe(false);

      const uploadToggleClicked = await clickButtonByText(page, 'Upload AMC File');
      expect(uploadToggleClicked).toBe(true);
      await waitUntil(() =>
        page.evaluate(() => Boolean(document.querySelector('input[type="file"][accept*=".xlsx"]'))),
      );

      const fileInjected = await injectFileIntoInput(
        page,
        'input[type="file"][accept*=".xlsx"]',
        buildDebtHoldingsXlsxBuffer(),
        'abakkus-debt-disclosure.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      expect(fileInjected).toBe(true);

      const afterUpload = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const statusEl = Array.from(document.querySelectorAll('[role="status"]'))
            .map((el) => el.textContent ?? '')
            .join(' ');
          const body = document.body.innerText;
          return {
            statusVerified: /verified\s*&\s*(loaded|mapped)/i.test(statusEl),
            uncachedCleared: !body.includes('No cached SEBI disclosure'),
            coverageOk: /1\s*\/\s*1/.test(body),
          };
        });
        return state.statusVerified && state.uncachedCleared && state.coverageOk ? state : null;
      }, 5_000);
      expect(afterUpload.statusVerified).toBe(true);
      expect(afterUpload.uncachedCleared).toBe(true);
      expect(afterUpload.coverageOk).toBe(true);

      // Verify Lock Vault does NOT appear when PIN is only typed, BEFORE Apply Session PIN is clicked
      await page.typeSelector('input[placeholder="Protect manual/sample session"]', '4829');
      const lockBtnBeforeApply = await page.evaluate(() =>
        Array.from(document.querySelectorAll('button')).some((b) =>
          b.textContent?.includes('Lock Vault'),
        ),
      );
      expect(lockBtnBeforeApply).toBe(false);

      const pinApplied = await clickButtonByText(page, 'Apply Session PIN');
      expect(pinApplied).toBe(true);

      // Bounded polling for PBKDF2 encryption + Lock Vault button appearance (up to 5s)
      const rawVaultBeforeReload = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const raw = window.sessionStorage.getItem('ad_portfolio_vault') ?? '';
          const hasLockBtn = Array.from(document.querySelectorAll('button')).some((b) =>
            b.textContent?.includes('Lock Vault'),
          );
          if (!raw || !hasLockBtn) return null;
          try {
            const parsed = JSON.parse(raw) as { pinProtected?: boolean };
            return parsed.pinProtected ? raw : null;
          } catch {
            return null;
          }
        });
        return state;
      }, 5_000);

      const parsedEnvelope = EncryptedVaultEnvelopeSchema.parse(
        JSON.parse(rawVaultBeforeReload),
      );
      expect(parsedEnvelope.pinProtected).toBe(true);
      expect(rawVaultBeforeReload).not.toContain('7.18% GOI');
      expect(rawVaultBeforeReload).not.toContain('Bajaj Finance');
      expect(rawVaultBeforeReload).not.toContain('Abakkus');

      // Reload via page.goto and verify lock + wrong PIN rejection + unlock restoration
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('Encrypted Session Vault Locked')),
      );

      await page.typeSelector('input[aria-label="Unlock Session PIN"]', '0000');
      expect(await clickExactUnlockButton(page)).toBe(true);

      // Bounded polling for PBKDF2 wrong-PIN rejection (up to 5s)
      const wrongPinState = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const stillLocked = document.body.innerText.includes('Encrypted Session Vault Locked');
          const hasErrorText = Array.from(document.querySelectorAll('[role="status"]')).some((el) =>
            /incorrect|invalid|wrong|failed|pin/i.test(el.textContent ?? ''),
          );
          return stillLocked && hasErrorText ? { stillLocked, hasErrorText } : null;
        });
        return state;
      }, 5_000);
      expect(wrongPinState.stillLocked).toBe(true);
      expect(wrongPinState.hasErrorText).toBe(true);

      await page.typeSelector('input[aria-label="Unlock Session PIN"]', '4829');
      expect(await clickExactUnlockButton(page)).toBe(true);

      // Bounded polling for PBKDF2 unlock + restored coverage (up to 5s)
      const unlockedState = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const body = document.body.innerText;
          const unlocked = !body.includes('Encrypted Session Vault Locked');
          const coveragePreserved = /1\s*\/\s*1/.test(body);
          const stillMapped = !body.includes('No cached SEBI disclosure');
          return unlocked && coveragePreserved && stillMapped
            ? { unlocked, coveragePreserved, stillMapped }
            : null;
        });
        return state;
      }, 5_000);
      expect(unlockedState.unlocked).toBe(true);
      expect(unlockedState.coveragePreserved).toBe(true);
      expect(unlockedState.stillMapped).toBe(true);

      // Verify restored manual disclosureDocs render inside Debt & Credit Quality tab after reload/unlock
      await switchToDebtTab(page);
      const restoredDebt = await readRenderedDebtSnapshot(page);
      expect(restoredDebt.tableRows.length).toBe(6);
      expect(restoredDebt.sovereignPct).toBeGreaterThan(0);
      expect(restoredDebt.aaPlusPct).toBeGreaterThan(0);
      expect(restoredDebt.cpPct).toBeGreaterThan(0);
      expect(restoredDebt.cdPct).toBeGreaterThan(0);
      expect(restoredDebt.trepsPct).toBeGreaterThan(0);
      expect(
        restoredDebt.tableRows.some(
          (r) => r.instrumentCell.includes('7.18% GOI - 24-Jul-2037') && r.debtWeightPct > 0,
        ),
      ).toBe(true);
      expect(
        restoredDebt.tableRows.some(
          (r) =>
            r.instrumentType === 'Commercial Paper (CP)' &&
            r.instrumentCell.includes('Bajaj Finance') &&
            r.debtWeightPct > 0,
        ),
      ).toBe(true);
      expect(
        restoredDebt.tableRows.some(
          (r) =>
            r.instrumentType === 'Certificate of Deposit (CD)' &&
            r.instrumentCell.includes('IndusInd Bank') &&
            r.debtWeightPct > 0,
        ),
      ).toBe(true);

      // Lock Vault -> Unlock -> Purge Session Now
      expect(await clickButtonByText(page, 'Lock Vault')).toBe(true);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('Encrypted Session Vault Locked')),
      );

      await page.typeSelector('input[aria-label="Unlock Session PIN"]', '4829');
      expect(await clickExactUnlockButton(page)).toBe(true);
      await waitUntil(() =>
        page.evaluate(() => {
          const locked = document.body.innerText.includes('Encrypted Session Vault Locked');
          const purgeBtn = Array.from(document.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Purge Session Now'),
          );
          return !locked && purgeBtn instanceof HTMLButtonElement && !purgeBtn.disabled;
        }),
      );

      expect(await clickButtonByText(page, 'Purge Session Now')).toBe(true);
      const purgedState = await waitUntil(async () => {
        const state = await page.evaluate(() => ({
          vaultItem: window.sessionStorage.getItem('ad_portfolio_vault'),
          clearedText: document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED'),
        }));
        return state.vaultItem === null && state.clearedText ? state : null;
      }, 5_000);
      expect(purgedState.vaultItem).toBeNull();
      expect(purgedState.clearedText).toBe(true);

      // Unpinned reload clearing: load portfolio WITHOUT PIN -> reload -> must purge automatically
      await clickButtonByText(page, 'Load Sample 3-Fund Portfolio');
      const unpinnedEnvRaw = await waitUntil(() =>
        page.evaluate(() => {
          const raw = window.sessionStorage.getItem('ad_portfolio_vault');
          return raw && document.body.innerText.includes('Sample Portfolio') ? raw : null;
        }),
      );
      expect(EncryptedVaultEnvelopeSchema.parse(JSON.parse(unpinnedEnvRaw)).pinProtected).toBe(
        false,
      );

      await page.goto(`${server.baseUrl}/portfolio-xray`);
      const afterUnpinnedReload = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const vaultItem = window.sessionStorage.getItem('ad_portfolio_vault');
          const statusText = Array.from(document.querySelectorAll('[role="status"]'))
            .map((el) => el.textContent ?? '')
            .join(' ');
          const clearedText = document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED');
          const lockedPrompt = document.body.innerText.includes('Encrypted Session Vault Locked');
          return vaultItem === null && clearedText ? { vaultItem, statusText, clearedText, lockedPrompt } : null;
        });
        return state;
      }, 5_000);
      expect(afterUnpinnedReload.vaultItem).toBeNull();
      expect(afterUnpinnedReload.clearedText).toBe(true);
      expect(afterUnpinnedReload.lockedPrompt).toBe(false);
      expect(afterUnpinnedReload.statusText).toMatch(
        /unpinned memory-key session cleared on reload/i,
      );

      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('Journey B (R4): renders non-zero Debt & Credit-Quality buckets (incl. 120256), enforces strict equity false-positive guard, responsive layout, artha- CSS, and Print PDF', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED')),
      );

      await importPayloadInXray(page, DEBT_PORTFOLIO_CSV);

      await waitUntil(
        () => page.evaluate(() => /5\s*\/\s*5/.test(document.body.innerText)),
        5_000,
      );

      await switchToDebtTab(page);

      const snapshot = await readRenderedDebtSnapshot(page);
      expect(snapshot.hasArthaClasses).toBe(true);
      expect(snapshot.hasNaN).toBe(false);
      expect(snapshot.hasUndefined).toBe(false);

      // Non-zero summary card percentages (NOT static eyebrow regexes)
      expect(snapshot.highGradePct).toBeGreaterThan(0);
      expect(snapshot.sovereignPct).toBeGreaterThan(0);
      expect(snapshot.aaPlusPct).toBeGreaterThan(0);
      expect(snapshot.belowAaPlusPct).toBeGreaterThan(0);
      expect(snapshot.cpPct).toBeGreaterThan(0);
      expect(snapshot.cdPct).toBeGreaterThan(0);
      expect(snapshot.trepsPct).toBeGreaterThan(0);

      // Non-zero rendered Debt table rows per tier & instrument type
      const hasPositiveTierRow = (tier: string) =>
        snapshot.tableRows.some((r) => r.creditTier === tier && r.debtWeightPct > 0);
      const hasPositiveTypeRow = (type: string) =>
        snapshot.tableRows.some((r) => r.instrumentType === type && r.debtWeightPct > 0);

      expect(hasPositiveTierRow('Sovereign')).toBe(true);
      expect(hasPositiveTierRow('AAA')).toBe(true);
      expect(hasPositiveTierRow('AA+')).toBe(true);
      expect(hasPositiveTierRow('AA & Below / Unrated')).toBe(true);
      expect(hasPositiveTierRow('A1+ / Short-Term')).toBe(true);
      expect(hasPositiveTierRow('Cash / TREPS / Reverse Repo')).toBe(true);
      expect(hasPositiveTypeRow('Certificate of Deposit (CD)')).toBe(true);
      expect(hasPositiveTypeRow('TREPS / Reverse Repo / Cash')).toBe(true);

      // Recharts XAxis culls verbose category ticks at 1440px (minTickGap={24}); verify all 5 instrument types via Data Table toggle
      const instrumentChartRows = await readBlueprintChartDataTable(
        page,
        'Debt Instrument Concentration (% of Debt Sleeve)',
      );
      const getChartInstrumentPct = (label: string): number => {
        const row = instrumentChartRows.find((r) => r.label === label);
        expect(row).toBeDefined();
        expect(row?.pctText).toMatch(/^\d+(?:\.\d+)?%$/);
        return row?.pctValue ?? 0;
      };
      expect(getChartInstrumentPct('Commercial Paper (CP)')).toBeGreaterThan(0);
      expect(getChartInstrumentPct('Certificate of Deposit (CD)')).toBeGreaterThan(0);
      expect(getChartInstrumentPct('Corporate Bonds / NCDs')).toBeGreaterThan(0);
      expect(getChartInstrumentPct('Sovereign / G-Sec / SDL / T-Bill')).toBeGreaterThan(0);
      expect(getChartInstrumentPct('TREPS / Reverse Repo / Cash')).toBeGreaterThan(0);

      await assertNoLucideIcons(page);
      await assertZeroBrandLeak(page);
      await assertNoHorizontalOverflow(page);
      await assertTouchTargetsMin44px(page);

      await page.setViewport(375, 812, true);
      await waitUntil(() => page.evaluate(() => window.innerWidth === 375), 3_000);
      await assertNoHorizontalOverflow(page);
      await assertTouchTargetsMin44px(page);

      await page.setViewport(1440, 900, false);
      await assertPrintHidesNoPrint(page);
      const pdfBytes = await page.printToPdf();
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // Equity false-positive guard on SAMPLE_PORTFOLIO (122639 holds genuine short-term T-Bills/CDs/CPs/TREPS, zero NCDs/AAA/AA+/equity leaks)
      await clickButtonByText(page, 'Purge Session Now');
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED')),
      );

      await clickButtonByText(page, 'Load Sample 3-Fund Portfolio');
      await waitUntil(
        () => page.evaluate(() => /3\s*\/\s*3/.test(document.body.innerText)),
        5_000,
      );

      await switchToDebtTab(page);
      const sampleSnapshot = await readRenderedDebtSnapshot(page);

      expect(sampleSnapshot.tableRows.length).toBeGreaterThan(0);
      expect(sampleSnapshot.aaPlusPct).toBe(0);
      expect(sampleSnapshot.belowAaPlusPct).toBe(0);
      expect(sampleSnapshot.highGradePct).toBeGreaterThanOrEqual(95);
      expect(sampleSnapshot.highGradePct).toBeLessThanOrEqual(100);
      expect(
        sampleSnapshot.tableRows.some((r) => r.instrumentType === 'Corporate Bonds / NCDs'),
      ).toBe(false);
      expect(sampleSnapshot.tableRows.some((r) => r.creditTier === 'AAA')).toBe(false);
      expect(sampleSnapshot.tableRows.some((r) => r.creditTier === 'AA+')).toBe(false);
      expect(
        sampleSnapshot.tableRows.some((r) => r.creditTier === 'AA & Below / Unrated'),
      ).toBe(false);

      // Exclude synthetic TREPS0000001 cash identifier while flagging real IN equity ISINs & foreign equity ISINs (e.g. US02079K3059)
      const equityIsinRe = /\b(?:IN[E8][A-Z0-9]{4}01\d{3}|(?!IN|TREPS)[A-Z]{2}[A-Z0-9]{9}\d)\b/;
      const leakedEquityNameRe =
        /\b(?:Infosys|ITC Limited|Alphabet|Netflix|Tata Consultancy|Power Grid|Coal India|Reliance Industries|Microsoft|PTC Industries|Radiant Cash)\b/i;
      for (const row of sampleSnapshot.tableRows) {
        expect(equityIsinRe.test(row.instrumentCell)).toBe(false);
        expect(leakedEquityNameRe.test(row.instrumentCell)).toBe(false);
      }

      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('Journey C (Adversarial): rejects corrupt HTML disguised as .xlsx, accepts .zip manual disclosure upload, and purges expired PIN-protected vault on Unlock', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED')),
      );

      await importPayloadInXray(page, BOUTIQUE_PORTFOLIO_CSV);

      await waitUntil(() =>
        page.evaluate(() =>
          Array.from(document.querySelectorAll('button')).some((b) =>
            b.textContent?.includes('Upload AMC File'),
          ),
        ),
      );

      await clickButtonByText(page, 'Upload AMC File');
      await waitUntil(() =>
        page.evaluate(() => Boolean(document.querySelector('input[type="file"][accept*=".xlsx"]'))),
      );

      await injectFileIntoInput(
        page,
        'input[type="file"][accept*=".xlsx"]',
        buildCorruptHtmlUploadBuffer(),
        'corrupt-disclosure.xlsx',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );

      const rejectedCheck = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const statusText = Array.from(document.querySelectorAll('[role="status"]'))
            .map((el) => el.textContent ?? '')
            .join(' ');
          return {
            hasRejectionMsg: /rejected|unsupported|empty/i.test(statusText),
            coverageZero: /0\s*\/\s*1/.test(document.body.innerText),
          };
        });
        return state.hasRejectionMsg ? state : null;
      }, 5_000);
      expect(rejectedCheck.hasRejectionMsg).toBe(true);
      expect(rejectedCheck.coverageZero).toBe(true);

      // Upload genuine .zip disclosure archive and verify extraction + Debt tab rendering
      const zipInjected = await injectFileIntoInput(
        page,
        'input[type="file"][accept*=".xlsx"]',
        buildDebtHoldingsZipBuffer(),
        'abakkus-disclosures-2026-10-31.zip',
        'application/zip',
      );
      expect(zipInjected).toBe(true);

      await waitUntil(
        () =>
          page.evaluate(
            () =>
              /1\s*\/\s*1/.test(document.body.innerText) &&
              !document.body.innerText.includes('No cached SEBI disclosure'),
          ),
        5_000,
      );

      await switchToDebtTab(page);
      const zipDebtSnapshot = await readRenderedDebtSnapshot(page);
      expect(
        zipDebtSnapshot.tableRows.some(
          (r) => r.instrumentType === 'Commercial Paper (CP)' && r.debtWeightPct > 0,
        ),
      ).toBe(true);
      expect(
        zipDebtSnapshot.tableRows.some(
          (r) => r.instrumentType === 'Certificate of Deposit (CD)' && r.debtWeightPct > 0,
        ),
      ).toBe(true);

      // Backdate expiresAt on a PIN-PROTECTED vault, reload, Unlock with valid PIN -> assert expiry error & purge
      await page.typeSelector('input[placeholder="Protect manual/sample session"]', '4829');
      expect(await clickButtonByText(page, 'Apply Session PIN')).toBe(true);

      await waitUntil(
        () =>
          page.evaluate(() => {
            const raw = window.sessionStorage.getItem('ad_portfolio_vault');
            if (!raw) return false;
            try {
              return Boolean((JSON.parse(raw) as { pinProtected?: boolean }).pinProtected);
            } catch {
              return false;
            }
          }),
        5_000,
      );

      await page.evaluate(() => {
        const raw = window.sessionStorage.getItem('ad_portfolio_vault');
        if (!raw) return;
        const parsed = JSON.parse(raw) as { expiresAt: number };
        parsed.expiresAt = Date.now() - 60_000;
        window.sessionStorage.setItem('ad_portfolio_vault', JSON.stringify(parsed));
      });

      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(
        () =>
          page.evaluate(() => document.body.innerText.includes('Encrypted Session Vault Locked')),
        5_000,
      );

      await page.typeSelector('input[aria-label="Unlock Session PIN"]', '4829');
      expect(await clickExactUnlockButton(page)).toBe(true);

      const afterExpiry = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const statusText = Array.from(document.querySelectorAll('[role="status"]'))
            .map((el) => el.textContent ?? '')
            .join(' ');
          const stillLocked = document.body.innerText.includes('Encrypted Session Vault Locked');
          const vaultItem = window.sessionStorage.getItem('ad_portfolio_vault');
          const clearedText = document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED');
          return !stillLocked && vaultItem === null
            ? { statusText, stillLocked, vaultItem, clearedText }
            : null;
        });
        return state;
      }, 5_000);

      expect(afterExpiry.vaultItem).toBeNull();
      expect(afterExpiry.stillLocked).toBe(false);
      expect(afterExpiry.clearedText).toBe(true);
      expect(afterExpiry.statusText).toContain('Vault session expired after 6 hours and was purged.');
      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);

  it('Journey D (Tier 4 Scenario 4 & Tier 2): JSON import, Regular-to-Direct canonicalSchemeCode, <4-digit PIN rejection, Local Audit, Export CSV round-trip, and Purge', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED')),
      );

      await importPayloadInXray(page, REGULAR_HYGIENE_JSON);

      await waitUntil(
        () =>
          page.evaluate(() => {
            const body = document.body.innerText;
            return /2\s*\/\s*2/.test(body) && body.includes('Artha Hygiene Investor');
          }),
        5_000,
      );

      // Verify Regular pill renders on 122640 while coverage is 2/2 via canonicalSchemeCode -> 122639
      const holdingsState = await page.evaluate(() => {
        const body = document.body.innerText;
        const pills = Array.from(document.querySelectorAll('.artha-pill')).map(
          (el) => el.textContent?.trim() ?? '',
        );
        return {
          hasRegularPill: pills.includes('Regular'),
          hasDirectPill: pills.includes('Direct'),
          hasInvestor: body.includes('Artha Hygiene Investor'),
        };
      });
      expect(holdingsState.hasRegularPill).toBe(true);
      expect(holdingsState.hasDirectPill).toBe(true);
      expect(holdingsState.hasInvestor).toBe(true);

      // Tier 2: <4-digit PIN rejection
      await page.typeSelector('input[placeholder="Protect manual/sample session"]', '123');
      expect(await clickButtonByText(page, 'Apply Session PIN')).toBe(true);
      const shortPinCheck = await waitUntil(async () => {
        const state = await page.evaluate(() => {
          const statusText = Array.from(document.querySelectorAll('[role="status"]'))
            .map((el) => el.textContent ?? '')
            .join(' ');
          const raw = window.sessionStorage.getItem('ad_portfolio_vault') ?? '{}';
          const pinProtected = Boolean((JSON.parse(raw) as { pinProtected?: boolean }).pinProtected);
          const hasLockBtn = Array.from(document.querySelectorAll('button')).some((b) =>
            b.textContent?.includes('Lock Vault'),
          );
          return /must be 4–6 digits|4-6 digits/i.test(statusText)
            ? { statusText, pinProtected, hasLockBtn }
            : null;
        });
        return state;
      }, 5_000);
      expect(shortPinCheck.pinProtected).toBe(false);
      expect(shortPinCheck.hasLockBtn).toBe(false);

      // Switch to Local Audit tab and assert Regular plan commission drag finding
      expect(await clickButtonByText(page, 'Local Audit', 'button[role="tab"]')).toBe(true);
      const auditCheck = await waitUntil(
        () =>
          page.evaluate(() => {
            const body = document.body.innerText;
            return body.includes('REGULAR_PLAN_COMMISSION_DRAG')
              ? {
                  hasCode: body.includes('REGULAR_PLAN_COMMISSION_DRAG'),
                  hasTitle: body.includes('1 Regular plan(s) detected in portfolio'),
                }
              : null;
          }),
        5_000,
      );
      expect(auditCheck.hasCode).toBe(true);
      expect(auditCheck.hasTitle).toBe(true);

      // Capture Export Holdings CSV output via URL.createObjectURL hook and round-trip re-import
      await page.evaluate(() => {
        const origCreateObjectURL = URL.createObjectURL.bind(URL);
        const origAnchorClick = HTMLAnchorElement.prototype.click;
        (window as unknown as { __capturedCsvText?: string; __capturedCsvName?: string }).__capturedCsvText =
          '';
        URL.createObjectURL = (blob: Blob | MediaSource) => {
          if (blob instanceof Blob) {
            blob.text().then((txt) => {
              (window as unknown as { __capturedCsvText?: string }).__capturedCsvText = txt;
            });
          }
          return origCreateObjectURL(blob);
        };
        HTMLAnchorElement.prototype.click = function clickSpy(this: HTMLAnchorElement) {
          if (this.download) {
            (window as unknown as { __capturedCsvName?: string }).__capturedCsvName =
              this.download;
          }
          return origAnchorClick.call(this);
        };
      });

      expect(await clickButtonByText(page, 'Export Holdings CSV')).toBe(true);
      const exported = await waitUntil(
        () =>
          page.evaluate(() => {
            const w = window as unknown as {
              __capturedCsvText?: string;
              __capturedCsvName?: string;
            };
            return w.__capturedCsvText && w.__capturedCsvText.length > 0
              ? { text: w.__capturedCsvText, filename: w.__capturedCsvName ?? '' }
              : null;
          }),
        5_000,
      );
      expect(exported.filename).toBe('arthadvisor-portfolio-holdings.csv');
      assertValidCsv(exported.text);
      expect(exported.text).toContain('122640');
      expect(exported.text).toContain('Regular');

      // Purge, re-import exported CSV, verify 2/2 coverage + Local Audit preserved, then Purge
      expect(await clickButtonByText(page, 'Purge Session Now')).toBe(true);
      await waitUntil(() =>
        page.evaluate(
          () =>
            window.sessionStorage.getItem('ad_portfolio_vault') === null &&
            document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED'),
        ),
      );

      await importPayloadInXray(page, exported.text.replace(/^\uFEFF/, ''));
      await waitUntil(
        () => page.evaluate(() => /2\s*\/\s*2/.test(document.body.innerText)),
        5_000,
      );

      expect(await clickButtonByText(page, 'Local Audit', 'button[role="tab"]')).toBe(true);
      await waitUntil(() =>
        page.evaluate(() => document.body.innerText.includes('REGULAR_PLAN_COMMISSION_DRAG')),
      );

      expect(await clickButtonByText(page, 'Purge Session Now')).toBe(true);
      const finalPurge = await waitUntil(async () => {
        const state = await page.evaluate(() => ({
          vaultItem: window.sessionStorage.getItem('ad_portfolio_vault'),
          clearedText: document.body.innerText.includes('NO ACTIVE PORTFOLIO LOADED'),
        }));
        return state.vaultItem === null && state.clearedText ? state : null;
      }, 5_000);
      expect(finalPurge.vaultItem).toBeNull();
      expect(finalPurge.clearedText).toBe(true);
      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  }, 90_000);
});
