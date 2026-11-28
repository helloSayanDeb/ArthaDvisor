/**
 * Node-only Playwright Chromium SPA page fetcher used by scripts/sync-holdings.ts (--browser).
 * Kept out of src/ so Next.js serverless builds remain free of Playwright dependencies.
 */
import type { Page } from '@playwright/test';
import type { BrowserHtmlFetcher } from '@/lib/ingestion/disclosureCrawler';
import { FETCH_HEADERS } from '@/lib/ingestion/disclosureCrawler';

async function launchChromiumBrowser(chromium: typeof import('@playwright/test').chromium) {
  const baseArgs = ['--no-sandbox', '--disable-setuid-sandbox'];
  try {
    return await chromium.launch({ headless: true, args: baseArgs });
  } catch {
    for (const channel of ['chrome', 'msedge'] as const) {
      try {
        return await chromium.launch({ headless: true, channel, args: baseArgs });
      } catch {
        // Try next installed browser channel
      }
    }
    return null;
  }
}

async function selectOptionByLabelOrText(
  locator: ReturnType<Page['locator']>,
  candidates: string[],
): Promise<boolean> {
  try {
    const options = await locator.locator('option').evaluateAll((els) =>
      els.map((el) => ({
        value: (el as HTMLOptionElement).value,
        text: (el.textContent ?? '').trim(),
      })),
    );
    for (const target of candidates) {
      const lower = target.toLowerCase();
      const match = options.find(
        (o) =>
          o.value.toLowerCase() === lower ||
          o.text.toLowerCase() === lower ||
          o.text.toLowerCase().includes(lower),
      );
      if (match && match.value) {
        await locator.selectOption(match.value, { timeout: 2500 });
        return true;
      }
    }
  } catch {
    // Ignore missing select
  }
  return false;
}

async function interactWithPortal(page: Page, targetUrl: string): Promise<void> {
  let host = '';
  try {
    host = new URL(targetUrl).hostname.toLowerCase();
  } catch {
    return;
  }

  const currentYear = String(new Date().getUTCFullYear());
  const prevYear = String(new Date().getUTCFullYear() - 1);
  const fyLabel = `${currentYear}-${Number.parseInt(currentYear, 10) + 1}`;
  const prevFyLabel = `${prevYear}-${currentYear}`;
  const monthCandidates = ['October', 'September', 'November', 'August'];

  try {
    if (host.includes('wealthcompanyamc.in')) {
      const buttons = page.locator('button:has-text("Monthly -")');
      const count = Math.min(12, await buttons.count().catch(() => 0));
      for (let i = 0; i < count; i++) {
        await buttons.nth(i).click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(400);
      }
    } else if (host.includes('canararobeco.com')) {
      const selects = page.locator('select');
      const selCount = await selects.count().catch(() => 0);
      if (selCount >= 2) {
        await selectOptionByLabelOrText(selects.nth(0), [currentYear, prevYear]);
        await selectOptionByLabelOrText(selects.nth(1), monthCandidates);
      }
      await page
        .locator('button:has-text("Submit"), input[type="submit"][value*="Submit" i]')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(2000);
    } else if (host.includes('taurusmutualfund.com')) {
      await page
        .locator('button:has-text("I am not a us person"), button:has-text("I am not a US person")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(500);
      await selectOptionByLabelOrText(
        page.locator('[id^="edit-field-monthly-portfolio-target-id"]').first(),
        [currentYear, prevYear],
      );
      await page.waitForTimeout(1500);
      await selectOptionByLabelOrText(
        page.locator('[id^="edit-field-month-target-id"]').first(),
        monthCandidates,
      );
      await page.waitForTimeout(2500);
    } else if (host.includes('navi.com')) {
      await page
        .locator('span:text-is("Monthly"), button:has-text("Monthly")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(800);
      const visFy = page.locator('select[name="financial_year"]:visible').first();
      const visMo = page.locator('select.month:visible').first();
      if ((await visFy.count().catch(() => 0)) > 0) {
        await selectOptionByLabelOrText(visFy, [fyLabel, prevFyLabel, currentYear]);
        await page.waitForTimeout(600);
        await selectOptionByLabelOrText(visMo, monthCandidates);
        await page.waitForTimeout(2000);
      }
    } else if (host.includes('unionmf.com')) {
      await page
        .locator('#accord-link-2, a:has-text("Factsheets & Portfolios")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(600);
      await page
        .locator('span:text-is("Portfolios")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(800);
      await page
        .locator('a.accord-link-right:has-text("Monthly Portfolios")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(2500);
    } else if (host.includes('jmfinancialmf.com')) {
      await page
        .locator('#subcategory-select')
        .selectOption('4', { timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(500);
      await selectOptionByLabelOrText(page.locator('#financial-year-select'), [
        `${currentYear} - ${Number.parseInt(currentYear, 10) + 1}`,
        `${prevYear} - ${currentYear}`,
      ]);
      await page.waitForTimeout(2000);
    } else if (host.includes('angelonemf.com')) {
      await page
        .locator('button:has-text("Portfolio Disclosures"), [role="tab"]:has-text("Portfolio Disclosures"), text=Portfolio Disclosures')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(800);
      const section = page
        .locator('section, div')
        .filter({ hasText: /Portfolio Disclosures/i })
        .last();
      await section
        .locator('button:has-text("Monthly"), [role="tab"]:has-text("Monthly")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(1500);
    } else if (host.includes('pgimindia.com')) {
      for (const tabName of ['Equity', 'Debt', 'Fund of Funds']) {
        await page
          .locator(`button:has-text("${tabName}"), [role="tab"]:has-text("${tabName}"), a:has-text("${tabName}")`)
          .first()
          .click({ timeout: 2500 })
          .catch(() => {});
        await page.waitForTimeout(1200);
      }
    } else if (host.includes('lakshyafunds.com')) {
      await page
        .locator('dialog.analytics-consent button:has-text("Decline"), dialog.analytics-consent button:has-text("Allow")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(400);
      const toggle = page
        .locator('button.compliance-picker-toggle:has-text("Portfolio Disclosures"), button:has-text("Portfolio Disclosures")')
        .first();
      await toggle.click({ timeout: 2500 }).catch(() => {});
      await page.waitForTimeout(600);
      const ctrlId = await toggle.getAttribute('aria-controls').catch(() => null);
      const reg = ctrlId ? page.locator(`#${ctrlId}`) : page;
      const selects = reg.locator('select');
      const selCount = await selects.count().catch(() => 0);
      if (selCount >= 3) {
        const schemeOpts = await selects.nth(0).locator('option').evaluateAll((els) =>
          els.map((el) => (el as HTMLOptionElement).value).filter(Boolean),
        );
        for (const schemeVal of schemeOpts.slice(0, 6)) {
          await selects.nth(0).selectOption(schemeVal, { timeout: 2500 }).catch(() => {});
          await page.waitForTimeout(300);
          await selectOptionByLabelOrText(selects.nth(1), monthCandidates);
          await page.waitForTimeout(300);
          await selectOptionByLabelOrText(selects.nth(2), [currentYear, prevYear]);
          await page.waitForTimeout(1500);
        }
      }
    } else if (host.includes('choicemf.com')) {
      const downloadTargets = page.locator('[aria-label="Download"], button:has-text("Download")');
      const count = Math.min(12, await downloadTargets.count().catch(() => 0));
      for (let i = 0; i < count; i++) {
        await downloadTargets.nth(i).click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(400);
      }
    } else if (host.includes('bandhanmutual.com')) {
      if (!page.url().includes('/downloads/portfolio-summary/monthly')) {
        await page
          .goto('https://bandhanmutual.com/downloads/portfolio-summary/monthly', {
            waitUntil: 'networkidle',
            timeout: 20000,
          })
          .catch(() => {});
        await page.waitForTimeout(1500);
      }
      const items = page.locator('div.hover\\:cursor-pointer, button, a').filter({
        hasText: /Portfolio as on/i,
      });
      const count = Math.min(12, await items.count().catch(() => 0));
      for (let i = 0; i < count; i++) {
        await items.nth(i).click({ timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(500);
      }
    } else if (host.includes('jioblackrockamc.com')) {
      for (const tabName of ['Disclosures', 'Fund Documents', 'Portfolio']) {
        await page
          .locator(`button:has-text("${tabName}"), [role="tab"]:has-text("${tabName}")`)
          .first()
          .click({ timeout: 1500 })
          .catch(() => {});
        await page.waitForTimeout(500);
      }
      // Ant Design Month dropdown defaults to current calendar month ("No documents found"); cycle recent completed months
      const monthSelect = page.locator('.ant-select').nth(1);
      if ((await monthSelect.count().catch(() => 0)) > 0) {
        for (const monthLabel of ['October', 'September', 'August']) {
          await monthSelect.click({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(400);
          const option = page
            .locator(
              `.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option:has-text("${monthLabel}")`,
            )
            .first();
          if ((await option.count().catch(() => 0)) > 0) {
            await option.click({ timeout: 2000 }).catch(() => {});
            await page.waitForTimeout(1600);
            const xlsxCount = await page
              .locator('a[href*=".xlsx"], a[href*=".xls"], a[href*=".zip"]')
              .count()
              .catch(() => 0);
            if (xlsxCount > 0) break;
          }
        }
      }
    } else if (host.includes('mahindramanulife.com')) {
      // Pre-seed welcome flag & reload cleanly if welcome overlay mounted before hydration
      const hasWelcome = await page
        .evaluate(() => {
          const seen = localStorage.getItem('mmmf_welcome_experience_seen') === '"1"';
          localStorage.setItem('mmmf_welcome_experience_seen', '"1"');
          return !seen || Boolean(document.querySelector('#welcome-experience-title'));
        })
        .catch(() => false);
      if (hasWelcome) {
        await page
          .context()
          .addInitScript(() => {
            try {
              if (location.hostname.includes('mahindramanulife.com')) {
                localStorage.setItem('mmmf_welcome_experience_seen', '"1"');
              }
            } catch {
              // ignore storage restriction
            }
          })
          .catch(() => {});
        await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
      }
      await page.waitForTimeout(4000);
      const usBtn = page.locator('button:has-text("I AM NOT A US PERSON")').first();
      if (await usBtn.isVisible({ timeout: 2500 }).catch(() => false)) {
        await usBtn.click({ timeout: 3000 }).catch(() => usBtn.click({ force: true }).catch(() => {}));
        await page.waitForTimeout(2000);
      }
      const toggleBtn = page.locator('button:has-text("Toggle Portfolio Disclosure")').first();
      if ((await toggleBtn.count().catch(() => 0)) > 0) {
        const expanded = await toggleBtn.getAttribute('aria-expanded').catch(() => null);
        if (expanded !== 'true') {
          await toggleBtn.click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(1200);
        }
      }
      await page
        .locator('a:has-text("Monthly Portfolio Disclosure")')
        .first()
        .click({ timeout: 2500 })
        .catch(() => {});
      await page.waitForTimeout(1500);
      const monthlyButtons = page.locator(
        '#disclosures-portfolio-disclosure-panel button[aria-label^="Download Monthly Portfolio Disclosure" i]',
      );
      const btnCount = Math.min(2, await monthlyButtons.count().catch(() => 0));
      const hintLabels: string[] = [];
      for (let i = 0; i < btnCount; i++) {
        const btn = monthlyButtons.nth(i);
        const aria = (await btn.getAttribute('aria-label').catch(() => null)) ?? '';
        if (aria) hintLabels.push(aria);
        await btn.scrollIntoViewIfNeeded().catch(() => {});
        await Promise.all([
          page.waitForEvent('download', { timeout: 10000 }).catch(() => null),
          btn.click({ timeout: 4000 }).catch(() => btn.click({ force: true }).catch(() => {})),
        ]);
        await page.waitForTimeout(500);
      }
      if (hintLabels.length > 0) {
        await page
          .evaluate((labels) => {
            (window as { __arthaDownloadHints?: string[] }).__arthaDownloadHints = labels;
          }, hintLabels)
          .catch(() => {});
      }
    } else if (host.includes('hsbc.co.in')) {
      await page
        .locator('button:has-text("Accept"), button:has-text("Monthly")')
        .first()
        .click({ timeout: 2000 })
        .catch(() => {});
      await page.waitForTimeout(1500);
    }
  } catch {
    // Bounded best-effort portal interaction; never throw
  }
}

export function createPlaywrightHtmlFetcher(): BrowserHtmlFetcher {
  return async (url: string, timeoutMs = 25000) => {
    let browser: import('@playwright/test').Browser | null = null;
    try {
      const { chromium } = await import('@playwright/test');
      browser = await launchChromiumBrowser(chromium);
      if (!browser) return null;

      const context = await browser.newContext({
        userAgent: FETCH_HEADERS['User-Agent'],
        acceptDownloads: true,
      });
      const page = await context.newPage();

      const jsonPayloads: string[] = [];
      const capturedDownloadUrls: string[] = [];

      page.on('download', (download) => {
        const dlUrl = download.url();
        if (dlUrl && !dlUrl.startsWith('blob:')) {
          let resolved = dlUrl;
          try {
            const parsed = new URL(dlUrl);
            const unwrapped = parsed.searchParams.get('filepath');
            if (unwrapped && /^https?:\/\//i.test(unwrapped)) {
              resolved = unwrapped;
            } else if (!/\.(?:xlsx?|zip|csv|pdf)(?:[?#].*)?$/i.test(dlUrl)) {
              const suggested = download.suggestedFilename() || 'portfolio.xlsx';
              const sep = dlUrl.includes('?') ? '&' : '?';
              resolved = `${dlUrl}${sep}_fn=${encodeURIComponent(suggested)}`;
            }
          } catch {
            // Keep original download URL
          }
          capturedDownloadUrls.push(resolved);
        }
        download.cancel().catch(() => {});
      });

      page.on('response', async (resp) => {
        try {
          const ct = resp.headers()['content-type'] ?? '';
          const respUrl = resp.url();
          if (ct.includes('json') && resp.status() === 200) {
            const text = await resp.text();
            if (
              /\.(?:xlsx?|zip|csv|pdf)/i.test(text) ||
              respUrl.includes('/api/downloads/documents') ||
              respUrl.includes('/api/v1/brochure/') ||
              respUrl.includes('portfolio-website-list') ||
              respUrl.includes('/api/ext/disclosures')
            ) {
              jsonPayloads.push(text);
            }
          }
        } catch {
          // Ignore opaque / aborted XHR responses
        }
      });

      const response = await page
        .goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
        .catch(() => null);

      if (!response) return null;

      await page.waitForLoadState('networkidle', { timeout: Math.min(7000, timeoutMs) }).catch(() => {});
      await page.waitForTimeout(1500);
      await interactWithPortal(page, page.url() || url);
      await page.waitForTimeout(1000);

      const html = await page.content();
      const domHrefs = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('a[href]'))
            .map((a) => `<a href="${(a as HTMLAnchorElement).href}">${(a.textContent ?? '').trim()}</a>`)
            .join('\n'),
        )
        .catch(() => '');
      const downloadHints = await page
        .evaluate(() => (window as { __arthaDownloadHints?: string[] }).__arthaDownloadHints ?? [])
        .catch(() => []);
      const downloadAnchors = capturedDownloadUrls
        .map(
          (dlUrl, idx) =>
            `<a href="${dlUrl}">${downloadHints[idx] ?? 'Captured Portfolio Download'}</a>`,
        )
        .join('\n');

      return {
        html: [html, domHrefs, downloadAnchors, ...jsonPayloads].filter(Boolean).join('\n'),
        finalUrl: page.url() || url,
        status: response.status(),
      };
    } catch {
      return null;
    } finally {
      await browser?.close().catch(() => {});
    }
  };
}
