import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import type {
  FundHoldingsDocument,
  HoldingsManifest,
} from '~types/holdings';
import type {
  AmfiCategoriesResponse,
  AmfiCategoryScheme,
  MfNavSeriesResponse,
  MfSchemeSummary,
} from '~types/mf';
import { AMFI_56_AMCS } from '../fixtures/amfi';
import {
  HOLDINGS_DOCS_BY_KEY,
  HOLDINGS_MANIFEST_56_AMCS,
} from '../fixtures/holdings';
import {
  MFAPI_BENCHMARK_120716,
  MFAPI_FLAT_NAV,
  MFAPI_PEER_118989,
  MFAPI_SEARCH_PARAG,
  MFAPI_SHORT_OVERLAP,
  MFAPI_VALID_122639,
  MFAPI_YOUNG_SCHEME,
} from '../fixtures/mfapi';

export interface ContractServerOptions {
  cronSecret?: string;
  manifestOverride?: HoldingsManifest;
}

export interface ContractServerHandle {
  url: string;
  port: number;
  close: () => Promise<void>;
}

const DEFAULT_CRON_SECRET = 'e2e-contract-cron-secret';

const EXTRA_SEARCH_SCHEMES: MfSchemeSummary[] = [
  {
    schemeCode: 119551,
    schemeName: 'SBI Bluechip Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'SBI Mutual Fund',
    category: 'Equity Scheme - Large Cap Fund',
    isinGrowth: 'INF200K01QX4',
    latestNav: 94.18,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 120503,
    schemeName: 'Axis ELSS Tax Saver Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'Axis Mutual Fund',
    category: 'Equity Scheme - ELSS',
    isinGrowth: 'INF846K01DP8',
    latestNav: 108.62,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 120716,
    schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'UTI Mutual Fund',
    category: 'Other Scheme - Index Funds',
    isinGrowth: 'INF789F01XA0',
    latestNav: 165.4,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 118989,
    schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'HDFC Mutual Fund',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF179K01BB8',
    latestNav: 1875.0,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 119062,
    schemeName: 'ICICI Prudential Liquid Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'ICICI Prudential Mutual Fund',
    category: 'Debt Scheme - Liquid Fund',
    isinGrowth: 'INF109K01VQ1',
    latestNav: 378.92,
    latestDate: '2026-11-26',
  },
];

const NAV_SERIES_CATALOG: Record<string, MfNavSeriesResponse> = {
  '122639': MFAPI_VALID_122639,
  '120716': MFAPI_BENCHMARK_120716,
  '118989': MFAPI_PEER_118989,
  '152101': MFAPI_YOUNG_SCHEME,
  '152555': MFAPI_SHORT_OVERLAP,
  '159001': MFAPI_FLAT_NAV,
  '119551': {
    ...MFAPI_PEER_118989,
    meta: {
      fund_house: 'SBI Mutual Fund',
      scheme_type: 'Open Ended Schemes',
      scheme_category: 'Equity Scheme - Large Cap Fund',
      scheme_code: 119551,
      scheme_name: 'SBI Bluechip Fund - Direct Plan - Growth',
      isin_growth: 'INF200K01QX4',
      isin_div_reinvestment: null,
    },
  },
  '120503': {
    ...MFAPI_PEER_118989,
    meta: {
      fund_house: 'Axis Mutual Fund',
      scheme_type: 'Open Ended Schemes',
      scheme_category: 'Equity Scheme - ELSS',
      scheme_code: 120503,
      scheme_name: 'Axis ELSS Tax Saver Fund - Direct Plan - Growth',
      isin_growth: 'INF846K01DP8',
      isin_div_reinvestment: null,
    },
  },
  '119062': {
    ...MFAPI_FLAT_NAV,
    meta: {
      fund_house: 'ICICI Prudential Mutual Fund',
      scheme_type: 'Open Ended Schemes',
      scheme_category: 'Debt Scheme - Liquid Fund',
      scheme_code: 119062,
      scheme_name: 'ICICI Prudential Liquid Fund - Direct Plan - Growth',
      isin_growth: 'INF109K01VQ1',
      isin_div_reinvestment: null,
    },
  },
};

function buildAmfiCategoriesPayload(
  categoryFilter: string | null,
  planFilter: string | null
): AmfiCategoriesResponse {
  const categoriesList = [
    'Equity Scheme - Flexi Cap Fund',
    'Equity Scheme - Large Cap Fund',
    'Equity Scheme - Mid Cap Fund',
    'Equity Scheme - ELSS',
    'Debt Scheme - Liquid Fund',
    'Other Scheme - Index Funds',
  ];

  const schemesByCategory: Record<string, AmfiCategoryScheme[]> = {};
  for (const cat of categoriesList) {
    schemesByCategory[cat] = [];
  }

  AMFI_56_AMCS.forEach((amcName, idx) => {
    const category = categoriesList[idx % categoriesList.length];
    const baseCode = 120000 + idx * 10;
    const isin = `INF${String(100 + idx).padStart(3, '0')}K${String(10000 + idx).padStart(5, '0')}`;
    const shortName = amcName.replace(' Mutual Fund', '');

    schemesByCategory[category].push(
      {
        schemeCode: baseCode,
        isinGrowth: isin,
        schemeName: `${shortName} Core Fund - Direct Plan - Growth`,
        amcName,
        category,
        nav: Number((45.2 + idx * 1.15).toFixed(4)),
        navDate: '27-Nov-2026',
        planType: 'Direct',
        optionType: 'Growth',
      },
      {
        schemeCode: baseCode + 1,
        isinGrowth: isin,
        schemeName: `${shortName} Core Fund - Regular Plan - Growth`,
        amcName,
        category,
        nav: Number((41.1 + idx * 1.05).toFixed(4)),
        navDate: '27-Nov-2026',
        planType: 'Regular',
        optionType: 'Growth',
      }
    );
  });

  const filteredByCategory: Record<string, AmfiCategoryScheme[]> = {};
  const activeCategories: string[] = [];
  let totalSchemes = 0;

  for (const [cat, rows] of Object.entries(schemesByCategory)) {
    if (
      categoryFilter &&
      categoryFilter.toLowerCase() !== 'all' &&
      cat.toLowerCase() !== categoryFilter.toLowerCase()
    ) {
      continue;
    }
    const matchingRows = rows.filter((row) => {
      if (!planFilter || planFilter.toLowerCase() === 'all') {
        return true;
      }
      return row.planType.toLowerCase() === planFilter.toLowerCase();
    });
    if (matchingRows.length > 0) {
      activeCategories.push(cat);
      filteredByCategory[cat] = matchingRows;
      totalSchemes += matchingRows.length;
    }
  }

  return {
    categories: activeCategories,
    schemesByCategory: filteredByCategory,
    totalSchemes,
    fetchedAt: '2026-11-27T18:35:00.000Z',
  };
}

function constantTimeTokenMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

interface RouteMeta {
  title: string;
  eyebrow: string;
  extraMarkup: string;
}

const CONTRACT_ROUTES: Record<string, RouteMeta> = {
  '/': {
    title: 'ArthaDvisor — Quantitative Mutual Fund Workbench',
    eyebrow: 'BLUEPRINT WORKBENCH',
    extraMarkup: '<p>Deterministic Indian MF calculators, quant analytics, and portfolio X-Ray.</p>',
  },
  '/calculators': {
    title: 'ArthaDvisor — Planning Calculators',
    eyebrow: 'FORWARD CALCULATORS',
    extraMarkup: '<p>SIP, Step-Up SIP, Lumpsum, SWP, STP, Goal Planner, ELSS 80C &amp; XIRR.</p>',
  },
  '/quant': {
    title: 'ArthaDvisor — Historical Quant & Research Lab',
    eyebrow: 'QUANT RESEARCH LAB',
    extraMarkup: '<p>Real-NAV backtests, rolling returns, Sharpe/Sortino, drawdown &amp; quartiles.</p>',
  },
  '/xray': {
    title: 'ArthaDvisor — Portfolio X-Ray & Ephemeral Vault',
    eyebrow: 'PORTFOLIO X-RAY',
    extraMarkup:
      '<p data-testid="disclosure-stamp">Last updated on 2026-10-31 (SEBI Monthly Disclosure)</p>',
  },
  '/simulator': {
    title: 'ArthaDvisor — Multi-Bucket Diversification & SWP Simulator',
    eyebrow: 'DIVERSIFICATION & SWP',
    extraMarkup: '<p>FIFO lot accounting &amp; FY 2024–26 Indian capital gains tax engine.</p>',
  },
};

function renderContractHtml(routePath: string, meta: RouteMeta): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${meta.title}</title>
  <style>
    :root {
      --ad-paper: #F5F5F1;
      --ad-sheet: #FFFFFF;
      --ad-tile: #F3F3F0;
      --ad-rule: #E1E1DA;
      --ad-ink: #121212;
      --ad-on-ink: #FFFFFF;
      --ad-muted: #6C6C65;
      --ad-graphite: #4B4B46;
      --ad-blue: #4353FF;
      --ad-blue-soft: #EEF0FF;
      --ad-font-display: system-ui, sans-serif;
      --ad-font-body: system-ui, sans-serif;
      --ad-font-mono: ui-monospace, monospace;
      --ad-dur-quick: 180ms;
      --ad-dur-draw: 800ms;
      --ad-ease: cubic-bezier(0.2, 0.8, 0.2, 1);
      --ad-ease-draw: cubic-bezier(0.65, 0.05, 0.25, 1);
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      max-width: 100%;
      overflow-x: hidden;
      background-color: var(--ad-paper);
      color: var(--ad-ink);
      font-family: var(--ad-font-body);
    }
    .artha-layout {
      max-width: 1120px;
      margin: 0 auto;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .artha-nav {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .artha-sheet {
      background: var(--ad-sheet);
      border: 1px solid var(--ad-rule);
      border-radius: 9px;
      padding: 20px;
    }
    .artha-display {
      font-family: var(--ad-font-display);
      font-weight: 400;
      letter-spacing: -0.03em;
      margin: 8px 0 12px;
      font-size: clamp(24px, 4vw, 36px);
    }
    .artha-eyebrow {
      font-family: var(--ad-font-mono);
      font-size: 11px;
      letter-spacing: 0.14em;
      color: var(--ad-muted);
      text-transform: uppercase;
    }
    .artha-btn, .artha-btn-outline, .artha-chip, .artha-input {
      min-height: 44px;
      min-width: 44px;
      font-family: var(--ad-font-body);
    }
    .artha-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 16px;
      border-radius: 6px;
      border: 1px solid transparent;
      background: var(--ad-ink);
      color: var(--ad-on-ink);
      cursor: pointer;
      transition: background-color var(--ad-dur-quick) var(--ad-ease);
    }
    .artha-btn-outline {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 16px;
      border-radius: 6px;
      border: 1px solid var(--ad-rule);
      background: var(--ad-sheet);
      color: var(--ad-ink);
      text-decoration: none;
    }
    .artha-chip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0 12px;
      border-radius: 999px;
      border: 1px solid var(--ad-rule);
      background: var(--ad-sheet);
      color: var(--ad-graphite);
      cursor: pointer;
    }
    .artha-input {
      width: 100%;
      padding: 10px 14px;
      border-radius: 6px;
      border: 1px solid var(--ad-rule);
      background: var(--ad-paper);
      color: var(--ad-ink);
    }
    .artha-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
      align-items: center;
    }
    .artha-st {
      fill: none;
      stroke: var(--ad-blue);
      stroke-width: 1.5;
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      animation: adDrawStroke var(--ad-dur-draw) var(--ad-ease-draw) forwards;
    }
    @keyframes adDrawStroke {
      to { stroke-dashoffset: 0; }
    }
    #artha-cmd-palette {
      display: none;
      margin-top: 12px;
      padding: 12px;
      border: 1px solid var(--ad-blue);
      background: var(--ad-blue-soft);
      border-radius: 6px;
    }
    #artha-cmd-palette[data-open="true"] {
      display: block;
    }
    @media (prefers-reduced-motion: reduce) {
      .artha-st {
        animation: none;
        stroke-dashoffset: 0;
      }
      *, *::before, *::after {
        transition-duration: 0.01ms !important;
        animation-duration: 0.01ms !important;
      }
    }
    @media print {
      body {
        background: #FFFFFF !important;
        background-image: none !important;
      }
      .artha-no-print {
        display: none !important;
      }
      .artha-sheet {
        box-shadow: none !important;
        border-color: #D4D4CE !important;
        break-inside: avoid;
      }
    }
  </style>
</head>
<body>
  <div class="artha-layout">
    <nav class="artha-nav artha-no-print" aria-label="Primary Navigation">
      <a class="artha-btn-outline" href="/">Home</a>
      <a class="artha-btn-outline" href="/calculators">Calculators</a>
      <a class="artha-btn-outline" href="/quant">Quant Lab</a>
      <a class="artha-btn-outline" href="/xray">Portfolio X-Ray</a>
      <a class="artha-btn-outline" href="/simulator">Simulator</a>
      <button type="button" class="artha-chip" id="cmd-trigger">Cmd+K Switcher</button>
    </nav>
    <main class="artha-sheet" data-route="${routePath}">
      <div class="artha-eyebrow">${meta.eyebrow}</div>
      <h1 class="artha-display">${meta.title}</h1>
      ${meta.extraMarkup}
      <svg width="160" height="48" viewBox="0 0 160 48" aria-label="Blueprint chart preview">
        <path class="artha-st" pathLength="1" d="M 8 40 L 56 26 L 104 30 L 152 8" />
      </svg>
      <div class="artha-controls">
        <input class="artha-input" id="contract-search-input" type="text" placeholder="Search Indian mutual funds..." aria-label="Search Indian mutual funds" />
        <button type="button" class="artha-btn" id="contract-action-btn">Analyze Scheme</button>
      </div>
      <div id="artha-cmd-palette" role="dialog" aria-label="Command Switcher" data-open="false">
        <span class="artha-eyebrow">COMMAND SWITCHER</span>
        <p id="cmd-last-shortcut">Ready</p>
      </div>
    </main>
  </div>
  <script>
    (function () {
      var palette = document.getElementById('artha-cmd-palette');
      var status = document.getElementById('cmd-last-shortcut');
      var trigger = document.getElementById('cmd-trigger');
      function togglePalette(label) {
        if (!palette) return;
        var next = palette.getAttribute('data-open') !== 'true';
        palette.setAttribute('data-open', String(next));
        if (status) status.textContent = label + ':' + String(next);
      }
      if (trigger) {
        trigger.addEventListener('click', function () {
          togglePalette('click');
        });
      }
      window.addEventListener('keydown', function (ev) {
        if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
          ev.preventDefault();
          togglePalette(ev.metaKey ? 'meta+k' : 'ctrl+k');
        } else if (ev.key === 'Escape' && palette) {
          palette.setAttribute('data-open', 'false');
        }
      });
    })();
  </script>
</body>
</html>`;
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(html);
}

export async function startContractServer(
  options: ContractServerOptions = {}
): Promise<ContractServerHandle> {
  const cronSecret = options.cronSecret ?? process.env.CRON_SECRET ?? DEFAULT_CRON_SECRET;
  const manifest = options.manifestOverride ?? HOLDINGS_MANIFEST_56_AMCS;
  const searchCatalog: MfSchemeSummary[] = [...MFAPI_SEARCH_PARAG, ...EXTRA_SEARCH_SCHEMES];

  const amcGroups = new Map<string, FundHoldingsDocument[]>();
  for (const doc of Object.values(HOLDINGS_DOCS_BY_KEY)) {
    const existing = amcGroups.get(doc.amcId) ?? [];
    existing.push(doc);
    amcGroups.set(doc.amcId, existing);
  }

  const server = http.createServer((req: IncomingMessage, res: ServerResponse) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = requestUrl.pathname;

    // 1. HTML Blueprint Contract Routes
    if (method === 'GET' && Object.prototype.hasOwnProperty.call(CONTRACT_ROUTES, pathname)) {
      const meta = CONTRACT_ROUTES[pathname];
      sendHtml(res, 200, renderContractHtml(pathname, meta));
      return;
    }

    // Optional worker file serving for browser pdfjs tests
    if (method === 'GET' && pathname === '/pdf.worker.min.mjs') {
      const workerPath = path.resolve(process.cwd(), 'public/pdf.worker.min.mjs');
      if (fs.existsSync(workerPath)) {
        const bytes = fs.readFileSync(workerPath);
        res.writeHead(200, {
          'content-type': 'application/javascript; charset=utf-8',
        });
        res.end(bytes);
        return;
      }
    }

    // 2. GET /api/mf/search
    if (method === 'GET' && pathname === '/api/mf/search') {
      const rawQuery = requestUrl.searchParams.get('q') ?? '';
      const trimmed = rawQuery.trim();
      if (trimmed.length < 2) {
        sendJson(res, 400, { error: 'Query parameter "q" must be at least 2 characters.' });
        return;
      }
      const plan = (requestUrl.searchParams.get('plan') ?? 'all').toLowerCase();
      const option = (requestUrl.searchParams.get('option') ?? 'all').toLowerCase();
      const needle = trimmed.toLowerCase();

      const results = searchCatalog.filter((item) => {
        const matchesQuery =
          item.schemeName.toLowerCase().includes(needle) ||
          String(item.schemeCode).includes(needle) ||
          (item.amcName?.toLowerCase().includes(needle) ?? false);
        const matchesPlan = plan === 'all' || item.planType.toLowerCase() === plan;
        const matchesOption = option === 'all' || item.optionType.toLowerCase() === option;
        return matchesQuery && matchesPlan && matchesOption;
      });

      sendJson(res, 200, { query: trimmed, results });
      return;
    }

    // 3. GET /api/mf/categories
    if (method === 'GET' && pathname === '/api/mf/categories') {
      const categoryFilter = requestUrl.searchParams.get('category');
      const planFilter = requestUrl.searchParams.get('plan');
      sendJson(res, 200, buildAmfiCategoriesPayload(categoryFilter, planFilter));
      return;
    }

    // 4. GET /api/mf/[code]
    if (method === 'GET' && pathname.startsWith('/api/mf/')) {
      const code = pathname.slice('/api/mf/'.length);
      if (!/^\d+$/.test(code)) {
        sendJson(res, 400, { error: `Invalid scheme code "${code}". Expected numeric AMFI code.` });
        return;
      }
      const found = NAV_SERIES_CATALOG[code];
      if (!found || code === '999999999') {
        sendJson(res, 404, { error: `Scheme ${code} not found.` });
        return;
      }
      sendJson(res, 200, found);
      return;
    }

    // 5. GET /api/holdings/manifest and /api/holdings/[amcOrScheme]
    if (method === 'GET' && pathname === '/api/holdings/manifest') {
      sendJson(res, 200, manifest);
      return;
    }

    if (method === 'GET' && pathname.startsWith('/api/holdings/')) {
      const amcOrScheme = decodeURIComponent(pathname.slice('/api/holdings/'.length)).trim();
      if (amcOrScheme === 'manifest') {
        sendJson(res, 200, manifest);
        return;
      }
      if (!/^[a-z0-9_-]{1,64}$/i.test(amcOrScheme)) {
        sendJson(res, 400, { error: 'Invalid holdings identifier' });
        return;
      }
      if (/^\d+$/.test(amcOrScheme)) {
        const directDoc = HOLDINGS_DOCS_BY_KEY[amcOrScheme];
        const canonicalCode = manifest.schemeIndex[amcOrScheme]?.canonicalSchemeCode;
        const resolvedDoc =
          directDoc ?? (canonicalCode ? HOLDINGS_DOCS_BY_KEY[String(canonicalCode)] : undefined);
        if (!resolvedDoc) {
          sendJson(res, 404, { error: `Holdings for scheme ${amcOrScheme} not found.` });
          return;
        }
        sendJson(
          res,
          200,
          directDoc
            ? resolvedDoc
            : {
                ...resolvedDoc,
                schemeCode: Number.parseInt(amcOrScheme, 10),
                schemeName:
                  manifest.schemeIndex[amcOrScheme]?.schemeName ?? resolvedDoc.schemeName,
              },
        );
        return;
      }
      const amcKey = amcOrScheme.toLowerCase();
      const schemes = amcGroups.get(amcKey);
      if (schemes && schemes.length > 0) {
        sendJson(res, 200, {
          amcId: amcKey,
          disclosureDate: schemes[0].disclosureDate,
          schemes,
        });
        return;
      }
      // Also allow looking up any of the 56 AMCs present in manifest
      const statusEntry = manifest.amcStatuses[amcKey];
      if (statusEntry && statusEntry.latestDisclosureDate) {
        sendJson(res, 200, {
          amcId: amcKey,
          disclosureDate: statusEntry.latestDisclosureDate,
          schemes: [],
        });
        return;
      }
      sendJson(res, 404, { error: `Holdings for "${amcOrScheme}" not found.` });
      return;
    }

    // 6. GET | POST /api/cron/sync-holdings
    if ((method === 'POST' || method === 'GET') && pathname === '/api/cron/sync-holdings') {
      const authHeader = req.headers.authorization ?? '';
      const prefix = 'Bearer ';
      const token = authHeader.startsWith(prefix) ? authHeader.slice(prefix.length) : '';
      if (!token || !constantTimeTokenMatch(token, cronSecret)) {
        sendJson(res, 401, { error: 'Unauthorized' });
        return;
      }
      const statusCounts: Record<string, number> = {};
      for (const entry of Object.values(manifest.amcStatuses)) {
        statusCounts[entry.status] = (statusCounts[entry.status] ?? 0) + 1;
      }
      sendJson(res, 200, {
        ok: true,
        syncedAt: new Date().toISOString(),
        dryRun: requestUrl.searchParams.get('dryRun') === '1',
        amcCount: Object.keys(manifest.amcStatuses).length,
        statusCounts,
      });
      return;
    }

    sendJson(res, 404, { error: 'Not Found' });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    throw new Error('Failed to bind contractServer to 127.0.0.1');
  }

  return {
    url: `http://127.0.0.1:${address.port}`,
    port: address.port,
    close: async () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      }),
  };
}
