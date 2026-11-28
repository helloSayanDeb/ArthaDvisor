/**
 * Node-only Playwright Chromium SPA page fetcher used by scripts/sync-holdings.ts (--browser).
 * Kept out of src/ so Next.js serverless builds remain free of Playwright dependencies.
 */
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

export function createPlaywrightHtmlFetcher(): BrowserHtmlFetcher {
  return async (url: string, timeoutMs = 25000) => {
    let browser: import('@playwright/test').Browser | null = null;
    try {
      const { chromium } = await import('@playwright/test');
      browser = await launchChromiumBrowser(chromium);
      if (!browser) return null;

      const context = await browser.newContext({
        userAgent: FETCH_HEADERS['User-Agent'],
      });
      const page = await context.newPage();

      const jsonPayloads: string[] = [];
      page.on('response', async (resp) => {
        try {
          const ct = resp.headers()['content-type'] ?? '';
          if (ct.includes('json') && resp.status() === 200) {
            const text = await resp.text();
            if (/\.(?:xlsx?|zip|csv|pdf)/i.test(text)) {
              jsonPayloads.push(text);
            }
          }
        } catch {
          // Ignore opaque / aborted XHR responses
        }
      });

      const response = await page
        .goto(url, { waitUntil: 'networkidle', timeout: timeoutMs })
        .catch(async () => page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs }));

      if (!response) return null;

      await page.waitForTimeout(1500);
      const html = await page.content();
      const domHrefs = await page
        .evaluate(() =>
          Array.from(document.querySelectorAll('a[href]'))
            .map((a) => `<a href="${(a as HTMLAnchorElement).href}">${(a.textContent ?? '').trim()}</a>`)
            .join('\n'),
        )
        .catch(() => '');

      return {
        html: [html, domHrefs, ...jsonPayloads].filter(Boolean).join('\n'),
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
