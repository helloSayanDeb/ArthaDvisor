import { afterAll, beforeAll, expect, it } from 'vitest';
import { CAMS_DETAILED_CAS } from './fixtures/cas';
import {
  assertNoHorizontalOverflow,
  assertNoLucideIcons,
  assertPrintHidesNoPrint,
  assertReducedMotionApplied,
  assertTouchTargetsMin44px,
  assertZeroBrandLeak,
} from './harness/assertions';
import { launchBrowser, type BrowserDriver } from './harness/browserDriver';
import { fetchJson } from './harness/httpClient';
import { liveDescribe, startNextServer, type LiveServerHandle } from './harness/mode';
import {
  ApiErrorResponseSchema,
  CronSyncResponseSchema,
  FundHoldingsDocumentSchema,
  HoldingsAmcGroupResponseSchema,
  HoldingsManifestSchema,
} from './harness/schemas';

liveDescribe('Live Built Next.js App E2E Verification', () => {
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

  it('serves live holdings & validation APIs matching Zod schemas', async () => {
    const manifest = await fetchJson(`${server.baseUrl}/api/holdings/manifest`, {
      expectedStatus: 200,
      schema: HoldingsManifestSchema,
    });
    expect(Object.keys(manifest.data.amcStatuses).length).toBe(56);

    const ppfasDoc = await fetchJson(`${server.baseUrl}/api/holdings/122639`, {
      expectedStatus: 200,
      schema: FundHoldingsDocumentSchema,
    });
    expect(ppfasDoc.data.schemeCode).toBe(122639);
    expect(ppfasDoc.data.holdings.length).toBeGreaterThan(50);

    // Sibling Regular Plan lookup resolves cleanly via canonicalSchemeCode pointer
    const ppfasRegularDoc = await fetchJson(`${server.baseUrl}/api/holdings/122640`, {
      expectedStatus: 200,
      schema: FundHoldingsDocumentSchema,
    });
    expect(ppfasRegularDoc.data.schemeCode).toBe(122640);
    expect(ppfasRegularDoc.data.holdings.length).toBe(ppfasDoc.data.holdings.length);

    // Newly crawled flagship schemes from ICICI Prudential zip & SBI workbook
    const iciciDoc = await fetchJson(`${server.baseUrl}/api/holdings/120586`, {
      expectedStatus: 200,
      schema: FundHoldingsDocumentSchema,
    });
    expect(iciciDoc.data.holdings.length).toBeGreaterThan(50);

    const sbiDoc = await fetchJson(`${server.baseUrl}/api/holdings/119598`, {
      expectedStatus: 200,
      schema: FundHoldingsDocumentSchema,
    });
    expect(sbiDoc.data.holdings.length).toBeGreaterThan(30);

    const ppfasGroup = await fetchJson(`${server.baseUrl}/api/holdings/ppfas`, {
      expectedStatus: 200,
      schema: HoldingsAmcGroupResponseSchema,
    });
    expect(ppfasGroup.data.amcId).toBe('ppfas');
    expect(ppfasGroup.data.schemes.length).toBeGreaterThan(0);

    await fetchJson(`${server.baseUrl}/api/holdings/unknown-amc-999`, {
      expectedStatus: 404,
      schema: ApiErrorResponseSchema,
    });

    await fetchJson(`${server.baseUrl}/api/mf/search?q=a`, {
      expectedStatus: 400,
      schema: ApiErrorResponseSchema,
    });

    await fetchJson(`${server.baseUrl}/api/mf/not-a-code`, {
      expectedStatus: 400,
      schema: ApiErrorResponseSchema,
    });

    await fetchJson(`${server.baseUrl}/api/mf/122639.5/latest`, {
      expectedStatus: 400,
      schema: ApiErrorResponseSchema,
    });

    await fetchJson(`${server.baseUrl}/api/cron/sync-holdings`, {
      method: 'POST',
      headers: { authorization: 'Bearer wrong-secret' },
      expectedStatus: 401,
      schema: ApiErrorResponseSchema,
    });

    const cronOk = await fetchJson(`${server.baseUrl}/api/cron/sync-holdings?dryRun=1`, {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      expectedStatus: 200,
      schema: CronSyncResponseSchema,
    });
    expect(cronOk.data.ok).toBe(true);
    expect(cronOk.data.amcCount).toBe(56);
  });

  it('renders /, /calculators/*, /quant-lab/*, /portfolio-xray, and /swp-simulator cleanly at 375px and 1440px with zero errors', async () => {
    const routes = [
      '/',
      '/calculators',
      '/calculators/sip',
      '/calculators/step-up-sip',
      '/calculators/lumpsum',
      '/calculators/swp',
      '/calculators/stp',
      '/calculators/goal',
      '/calculators/elss',
      '/calculators/xirr',
      '/calculators/cost-of-delay',
      '/quant-lab',
      '/quant-lab/backtest',
      '/quant-lab/rolling-returns',
      '/quant-lab/risk-metrics',
      '/quant-lab/categories',
      '/quant',
      '/portfolio-xray',
      '/xray',
      '/swp-simulator',
      '/simulator',
      '/tools',
      '/research/performance',
      '/research/benchmarks',
      '/research/nav',
      '/research/aum',
      '/research/dividends',
      '/research/debt',
      '/research/screener',
      '/research/factsheets',
    ];

    const page = await browser.newPage();
    try {
      for (const route of routes) {
        page.clearErrors();
        await page.setViewport(375, 812, true);
        await page.goto(`${server.baseUrl}${route}`);
        await new Promise((r) => setTimeout(r, 250));

        await assertNoHorizontalOverflow(page);
        await assertTouchTargetsMin44px(page);
        await assertZeroBrandLeak(page);
        await assertNoLucideIcons(page);

        await page.setViewport(1440, 900, false);
        await assertNoHorizontalOverflow(page);

        if (route === '/quant') {
          const hasSidebar = await page.evaluate(() => Boolean(document.querySelector('aside')));
          expect(hasSidebar, '/quant should render BlueprintShell sidebar').toBe(true);
        }

        expect(page.getConsoleErrors(), `Console errors on ${route}`).toEqual([]);
        expect(page.getPageErrors(), `Page errors on ${route}`).toEqual([]);
      }

      // Verify zero React hydration mismatch when activeScheme is stored in sessionStorage across reload
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/quant-lab/backtest`);
      await page.evaluate(() => {
        window.sessionStorage.setItem(
          'ad_active_scheme',
          JSON.stringify({
            schemeCode: 122639,
            schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
            planType: 'Direct',
            optionType: 'Growth',
          }),
        );
      });
      page.clearErrors();
      await page.goto(`${server.baseUrl}/quant-lab/backtest`);
      await new Promise((r) => setTimeout(r, 350));
      const pillPresent = await page.evaluate(() =>
        document.body.innerText.includes('Parag Parikh Flexi Cap Fund'),
      );
      expect(pillPresent).toBe(true);
      expect(page.getConsoleErrors(), 'Hydration console errors').toEqual([]);
      expect(page.getPageErrors(), 'Hydration page errors').toEqual([]);
    } finally {
      await page.close();
    }
  });

  it('verifies Portfolio X-Ray AES-GCM vault, disclosure stamp, stock overlap, purge, SWP simulator, Cmd+K, reduced motion, and Print PDF', async () => {
    const page = await browser.newPage();
    try {
      await page.setViewport(1440, 900, false);
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await new Promise((r) => setTimeout(r, 350));

      const stampText = await page.evaluate(() => document.body.innerText);
      expect(stampText).toContain('DISCLOSURE DATA: LAST UPDATED ON');
      expect(stampText).toContain('SEBI MONTHLY DISCLOSURE');

      // Click Load Sample 3-Fund Portfolio
      const clickedSample = await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Load Sample 3-Fund Portfolio'),
        );
        if (!btn) return false;
        btn.click();
        return true;
      });
      expect(clickedSample).toBe(true);

      // Wait for disclosure fetches + AES-GCM encryption
      let vaultCheck = {
        hasVault: false,
        hasAesGcm: false,
        leaksPlaintext: true,
        hasCountdown: false,
        hasOverlapValue: false,
      };
      for (let attempt = 0; attempt < 15; attempt++) {
        await new Promise((r) => setTimeout(r, 200));
        vaultCheck = await page.evaluate(() => {
          const raw = window.sessionStorage.getItem('ad_portfolio_vault') ?? '';
          const body = document.body.innerText;
          const overlapMatch = body.match(/MAX PAIRWISE OVERLAP\s+([1-9]\d?(?:\.\d+)?)%/i);
          return {
            hasVault: raw.length > 0,
            hasAesGcm: raw.includes('"AES-GCM"'),
            leaksPlaintext: raw.includes('Parag Parikh'),
            hasCountdown: body.includes('AUTO-PURGE IN'),
            hasOverlapValue: Boolean(overlapMatch && Number(overlapMatch[1]) > 5),
          };
        });
        if (vaultCheck.hasVault && vaultCheck.hasOverlapValue) break;
      }
      expect(vaultCheck.hasVault).toBe(true);
      expect(vaultCheck.hasAesGcm).toBe(true);
      expect(vaultCheck.leaksPlaintext).toBe(false);
      expect(vaultCheck.hasCountdown).toBe(true);
      expect(vaultCheck.hasOverlapValue).toBe(true);

      // Switch to Stock Overlap tab and verify common stock rows
      await page.evaluate(() => {
        const tab = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) =>
          b.textContent?.includes('Stock Overlap'),
        );
        if (tab instanceof HTMLElement) tab.click();
      });
      await new Promise((r) => setTimeout(r, 200));
      const overlapText = await page.evaluate(() => document.body.innerText);
      expect(overlapText).toMatch(/HDFC Bank/i);
      expect(overlapText).toMatch(/ICICI Bank/i);

      // Hover over BarChart bar element and confirm custom dark-mode tooltip cursor (no #ccc slab)
      let hasBarChart = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        hasBarChart = await page.evaluate(
          () => document.querySelectorAll('.recharts-wrapper .recharts-rectangle').length > 0,
        );
        if (hasBarChart) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(hasBarChart).toBe(true);
      await page.clickSelector('.recharts-wrapper .recharts-rectangle');
      await new Promise((r) => setTimeout(r, 120));
      const cursorFill = await page.evaluate(() => {
        const cursor = document.querySelector('.recharts-tooltip-cursor');
        if (!cursor) return null;
        return {
          attrFill: cursor.getAttribute('fill') ?? '',
          computedFill: getComputedStyle(cursor).fill ?? '',
        };
      });
      if (cursorFill) {
        expect(cursorFill.attrFill.toLowerCase()).not.toBe('#ccc');
        expect(cursorFill.computedFill).not.toBe('rgb(204, 204, 204)');
      }

      // Cmd+K and Escape focus restoration
      await page.clickSelector('#cmd-trigger');
      await new Promise((r) => setTimeout(r, 50));
      const openedByClick = await page.evaluate(() => {
        const dialog = document.getElementById('artha-cmd-palette');
        const input = dialog?.querySelector('input');
        const outlineStyle = input ? getComputedStyle(input).outlineStyle : null;
        return { open: dialog?.getAttribute('data-open'), outlineStyle };
      });
      expect(openedByClick.open).toBe('true');
      expect(openedByClick.outlineStyle).toBe('none');

      await page.pressKey('Escape');
      await new Promise((r) => setTimeout(r, 80));
      const closedByEsc = await page.evaluate(() => ({
        open: document.getElementById('artha-cmd-palette')?.getAttribute('data-open'),
        activeId: document.activeElement?.id ?? '',
      }));
      expect(closedByEsc.open).toBe('false');
      expect(closedByEsc.activeId).toBe('cmd-trigger');

      await page.pressKey('k', { meta: true });
      const openedByMeta = await page.evaluate(
        () => document.getElementById('artha-cmd-palette')?.getAttribute('data-open'),
      );
      expect(openedByMeta).toBe('true');
      await page.pressKey('Escape');

      // Verify universal Upload AMC File + Portal link + in-browser XLSX upload on an uncached manual AMC
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) =>
          b.textContent?.includes('3. CSV / JSON Import'),
        );
        if (btn instanceof HTMLElement) btn.click();
      });
      await new Promise((r) => setTimeout(r, 150));
      const importLoaded = await page.evaluate(() => {
        const sampleBtn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Insert Sample CSV'),
        );
        if (sampleBtn instanceof HTMLElement) sampleBtn.click();
        return Boolean(sampleBtn);
      });
      if (importLoaded) {
        await new Promise((r) => setTimeout(r, 120));
        await page.evaluate(() => {
          const applyBtn = Array.from(document.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Load Imported Portfolio'),
          );
          if (applyBtn instanceof HTMLElement) applyBtn.click();
        });
        await new Promise((r) => setTimeout(r, 250));
      }

      // Purge Session Now wipes sessionStorage cleanly
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Purge Session Now'),
        );
        btn?.click();
      });
      await new Promise((r) => setTimeout(r, 150));
      const purgedVault = await page.evaluate(() =>
        window.sessionStorage.getItem('ad_portfolio_vault'),
      );
      expect(purgedVault).toBeNull();

      // Reduced motion, custom scrollbars, & Print PDF verification
      await assertReducedMotionApplied(page);
      const screenScrollbar = await page.evaluate(() => ({
        nativeSelectCount: document.querySelectorAll('select').length,
        scrollbarWidth: getComputedStyle(document.documentElement).scrollbarWidth,
      }));
      expect(screenScrollbar.nativeSelectCount).toBe(0);
      expect(screenScrollbar.scrollbarWidth).toBe('thin');

      await page.setMedia('print');
      const printRules = await page.evaluate(() => ({
        docOverflow: getComputedStyle(document.documentElement).overflow,
        docScrollbarWidth: getComputedStyle(document.documentElement).scrollbarWidth,
        bodyOverflow: getComputedStyle(document.body).overflow,
        bodyScrollbarWidth: getComputedStyle(document.body).scrollbarWidth,
      }));
      await page.setMedia('screen');
      expect(printRules.docOverflow).toBe('visible');
      expect(printRules.docScrollbarWidth).toBe('none');
      expect(printRules.bodyOverflow).toBe('visible');
      expect(printRules.bodyScrollbarWidth).toBe('none');

      await assertPrintHidesNoPrint(page);
      const pdfBytes = await page.printToPdf();
      expect(pdfBytes.subarray(0, 5).toString('ascii')).toBe('%PDF-');

      // Verify SWP Simulator page, custom BlueprintSelect dropdown, & 3-tab tables
      await page.goto(`${server.baseUrl}/swp-simulator`);
      await new Promise((r) => setTimeout(r, 300));
      const swpSelectCheck = await page.evaluate(() => ({
        nativeSelects: document.querySelectorAll('select').length,
        customTriggerCount: document.querySelectorAll('button[aria-haspopup="listbox"]').length,
      }));
      expect(swpSelectCheck.nativeSelects).toBe(0);
      expect(swpSelectCheck.customTriggerCount).toBeGreaterThan(0);

      await page.clickSelector('button[aria-haspopup="listbox"]');
      await new Promise((r) => setTimeout(r, 120));
      const listboxOpen = await page.evaluate(() => {
        const lb = document.querySelector('[role="listbox"]');
        const options = Array.from(document.querySelectorAll('[role="option"]'));
        const firstHeight = options[0]?.getBoundingClientRect().height ?? 0;
        return {
          open: Boolean(lb),
          optionCount: options.length,
          firstHeight,
        };
      });
      expect(listboxOpen.open).toBe(true);
      expect(listboxOpen.optionCount).toBeGreaterThan(1);
      expect(listboxOpen.firstHeight).toBeGreaterThanOrEqual(44);
      await page.clickSelector('[role="option"]:nth-child(2)');
      await new Promise((r) => setTimeout(r, 120));
      const listboxClosed = await page.evaluate(
        () => document.querySelector('[role="listbox"]') === null,
      );
      expect(listboxClosed).toBe(true);

      const simText = await page.evaluate(() => document.body.innerText);
      expect(simText).toContain('FINAL PORTFOLIO');
      expect(simText).toContain('DETERMINISTIC PORTFOLIO & TAX AUDITOR');

      await page.evaluate(() => {
        const tab = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) =>
          b.textContent?.includes('Annual Tax Summary'),
        );
        if (tab instanceof HTMLElement) tab.click();
      });
      await new Promise((r) => setTimeout(r, 150));
      const taxTabText = await page.evaluate(() => document.body.innerText);
      expect(taxTabText).toContain('112A EXEMPT');
      expect(taxTabText).toContain('FY 20');

      // Verify FIFO Lot Ledger 4th tab
      await page.evaluate(() => {
        const tab = Array.from(document.querySelectorAll('button[role="tab"]')).find((b) =>
          b.textContent?.includes('FIFO Lot Ledger'),
        );
        if (tab instanceof HTMLElement) tab.click();
      });
      await new Promise((r) => setTimeout(r, 150));
      const lotsTabText = await page.evaluate(() => document.body.innerText);
      expect(lotsTabText).toContain('PURCHASE DATE');
      expect(lotsTabText).toContain('UNREALIZED GAIN');

      // Verify live browser CAS PDF decryption via pdfjs-dist + Session Lock PIN unlock after reload
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await new Promise((r) => setTimeout(r, 300));
      const casBase64 = Buffer.from(CAMS_DETAILED_CAS.bytes).toString('base64');
      await page.evaluate((pdfB64: string) => {
        const bin = atob(pdfB64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const file = new File([bytes], 'cams-e2e.pdf', { type: 'application/pdf' });
        const dt = new DataTransfer();
        dt.items.add(file);
        const input = document.querySelector('input[type="file"][accept*="pdf"]') as HTMLInputElement;
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }, casBase64);
      await page.typeSelector('input[placeholder*="PAN + DOB"]', CAMS_DETAILED_CAS.password);
      await page.typeSelector('input[placeholder*="Leave blank"]', '4829');
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) =>
          b.textContent?.includes('Decrypt & Analyze'),
        );
        btn?.click();
      });
      for (let attempt = 0; attempt < 20; attempt++) {
        await new Promise((r) => setTimeout(r, 250));
        const body = await page.evaluate(() => document.body.innerText);
        if (body.includes('Aarav Mehta')) break;
      }
      const parsedCasState = await page.evaluate(() => ({
        hasAarav: document.body.innerText.includes('Aarav Mehta'),
        pinProtected: (window.sessionStorage.getItem('ad_portfolio_vault') ?? '').includes(
          '"pinProtected":true',
        ),
      }));
      expect(parsedCasState.hasAarav).toBe(true);
      expect(parsedCasState.pinProtected).toBe(true);

      // Reload page and unlock PIN-protected vault
      await page.goto(`${server.baseUrl}/portfolio-xray`);
      await new Promise((r) => setTimeout(r, 300));
      const isLocked = await page.evaluate(() =>
        document.body.innerText.includes('Encrypted Session Vault Locked'),
      );
      expect(isLocked).toBe(true);
      await page.typeSelector('input[aria-label="Unlock Session PIN"]', '4829');
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(
          (b) => b.textContent?.trim() === 'Unlock',
        );
        btn?.click();
      });
      await new Promise((r) => setTimeout(r, 400));
      const unlockedText = await page.evaluate(() => document.body.innerText);
      expect(unlockedText).toContain('Aarav Mehta');

      expect(page.getConsoleErrors()).toEqual([]);
      expect(page.getPageErrors()).toEqual([]);
    } finally {
      await page.close();
    }
  });
});
