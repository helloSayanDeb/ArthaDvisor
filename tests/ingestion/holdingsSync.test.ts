import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { syncHoldings } from '@/lib/ingestion/holdingsSync';

function buildSchemeWorkbookBuffer(schemeTitle: string, dateLabel: string): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    [schemeTitle],
    [`Monthly Portfolio Statement as on ${dateLabel}`],
    ['ISIN', 'Name of the Instrument', 'Industry / Sector', '% to Net Assets'],
    ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 50],
    ['INE009A01021', 'Infosys Ltd.', 'IT - Software', 50],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Portfolio');
  return new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);
}

function buildMockNavAllTxt(): string {
  const lines: string[] = [
    'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date',
    'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
    'Zerodha CASE Mutual Fund',
    '152237;INF0R8F01018;-;Zerodha Nifty LargeMidcap 250 Index Fund - Direct Plan - Growth;15.20;28-Nov-2026',
    'NJ Mutual Fund',
    '149123;INF0J8L01016;-;NJ Overnight Fund - Direct Plan - Growth;1050.10;28-Nov-2026',
    'Mahindra Manulife Mutual Fund',
    '141999;INF174K01019;-;Mahindra Manulife Multi Cap Fund - Direct Plan - Growth;32.45;28-Nov-2026',
  ];
  for (let i = 1; i <= 30; i++) {
    lines.push(`Test House ${i} Mutual Fund`);
    lines.push(`${900000 + i};INF000X01${String(i).padStart(3, '0')};-;Test House ${i} Equity Fund - Direct Plan - Growth;10.00;28-Nov-2026`);
  }
  return lines.join('\n');
}

describe('syncHoldings M2 fixes', () => {
  it('ignores out-of-bounds future priorLiveDates (e.g. 2037-07-24) so stale corrupted snapshots refresh without --force', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'arthadvisor-sync-future-'));
    const validXlsx = buildSchemeWorkbookBuffer('Zerodha Nifty LargeMidcap 250 Index Fund', '31-Oct-2026');
    const navAllTxt = buildMockNavAllTxt();

    try {
      await fs.writeFile(
        path.join(tmpDir, 'zerodha-case.json'),
        JSON.stringify({
          amcId: 'zerodha-case',
          amcName: 'Zerodha CASE Mutual Fund',
          disclosureDate: '2037-07-24',
          schemes: [
            {
              schemeCode: 152237,
              schemeName: 'Zerodha Nifty LargeMidcap 250 Index Fund - Direct Plan - Growth',
              amcId: 'zerodha-case',
              amcName: 'Zerodha CASE Mutual Fund',
              category: 'Equity Scheme - Index Fund',
              disclosureDate: '2037-07-24',
              sourceLabel: 'Verified AMC Monthly Disclosure (Zerodha CASE Mutual Fund)',
              lastCheckedAt: '2026-11-01T00:00:00Z',
              verification: { passed: true, score: 100, totalEquityPct: 100, totalWeightPct: 100, validIsinRatio: 1, warnings: [] },
              holdings: [{ isin: 'INE040A01034', instrumentName: 'HDFC Bank Ltd.', sector: 'Banks', marketCap: 'Large Cap', weightPct: 100 }],
            },
          ],
        }),
      );

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('NAVAll.txt') && !url.includes('SIF_NAVAll')) {
          return new Response(navAllTxt, { status: 200, headers: { 'content-type': 'text/plain' } });
        }
        if (url.includes('SIF_NAVAll.txt')) {
          return new Response('', { status: 404 });
        }
        if (url.includes('advisorkhoj.com')) {
          return new Response(
            '<html><body><a href="https://cdn.zerodha.test/Zerodha_Nifty_LargeMidcap_250_31-Oct-2026.xlsx">Monthly Portfolio Oct 2026</a></body></html>',
            { status: 200, headers: { 'content-type': 'text/html' } },
          );
        }
        if (url.includes('cdn.zerodha.test')) {
          return new Response(Buffer.from(validXlsx), {
            status: 200,
            headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
          });
        }
        return new Response('Not found', { status: 404 });
      });

      try {
        const summary = await syncHoldings({
          dryRun: false,
          force: false,
          useBrowser: false,
          amcFilter: ['zerodha-case'],
          dataDir: tmpDir,
        });
        expect(summary.statusCounts.synced).toBe(1);
        const updatedManifest = JSON.parse(
          await fs.readFile(path.join(tmpDir, 'manifest.json'), 'utf-8'),
        ) as { amcStatuses: Record<string, { latestDisclosureDate: string | null }> };
        expect(updatedManifest.amcStatuses['zerodha-case'].latestDisclosureDate).toBe('2026-10-31');
      } finally {
        fetchSpy.mockRestore();
      }
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('executes json_api discovery before AdvisorKhoj/Tier 2 and allows Tier 2 to refresh stale Tier 1B results', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'arthadvisor-sync-tiers-'));
    const currentYear = new Date().getUTCFullYear();
    const njXlsx = buildSchemeWorkbookBuffer('NJ Overnight Fund', `31-Oct-${currentYear}`);
    const stale2025Xlsx = buildSchemeWorkbookBuffer('Mahindra Manulife Multi Cap Fund', '31-Dec-2025');
    const fresh2026Xlsx = buildSchemeWorkbookBuffer('Mahindra Manulife Multi Cap Fund', `31-Oct-${currentYear}`);
    const navAllTxt = buildMockNavAllTxt();

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('NAVAll.txt') && !url.includes('SIF_NAVAll')) {
        return new Response(navAllTxt, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      if (url.includes('SIF_NAVAll.txt')) {
        return new Response('', { status: 404 });
      }
      if (url.includes('njmutualfund.com/njmutualfundws/api/njmf-download')) {
        return new Response(
          JSON.stringify({
            sections: [
              {
                name: `Monthly Portfolio Disclosure ${currentYear}`,
                files: [
                  {
                    label: `NJ_MF_Monthly_Portfolio_NJOVERFD_October_${currentYear}`,
                    url: 'https://www.njmutualfund.com/njmutualfundws/api/download/nj-oct.xlsx',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('nj-oct.xlsx')) {
        return new Response(Buffer.from(njXlsx), {
          status: 200,
          headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        });
      }
      if (url.includes(`advisorkhoj.com/mutual-funds-research/mutual-fund-portfolio/Mahindra-Mutual-Fund/${currentYear - 1}`)) {
        return new Response(
          '<html><body><a href="https://cdn.mahindra.test/MM_Monthly_Dec_2025.xlsx">Monthly Portfolio Dec 2025</a></body></html>',
          { status: 200, headers: { 'content-type': 'text/html' } },
        );
      }
      if (url.includes('MM_Monthly_Dec_2025.xlsx')) {
        return new Response(Buffer.from(stale2025Xlsx), {
          status: 200,
          headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        });
      }
      if (url.includes(`MM_Monthly_Oct_${currentYear}.xlsx`)) {
        return new Response(Buffer.from(fresh2026Xlsx), {
          status: 200,
          headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
        });
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const summary = await syncHoldings({
        dryRun: false,
        force: false,
        useBrowser: true,
        browserFetcher: async (portalUrl) => {
          if (portalUrl.includes('mahindramanulife')) {
            return {
              html: `<a href="https://cdn.mahindra.test/MM_Monthly_Oct_${currentYear}.xlsx">Monthly Portfolio Oct ${currentYear}</a>`,
              finalUrl: portalUrl,
              status: 200,
            };
          }
          return null;
        },
        amcFilter: ['nj', 'mahindra-manulife'],
        dataDir: tmpDir,
      });

      expect(summary.tieredCoverage.tier1a).toBe(1);
      expect(summary.tieredCoverage.tier2).toBe(1);

      const manifest = JSON.parse(
        await fs.readFile(path.join(tmpDir, 'manifest.json'), 'utf-8'),
      ) as { amcStatuses: Record<string, { latestDisclosureDate: string | null }> };
      expect(manifest.amcStatuses.nj.latestDisclosureDate).toBe(`${currentYear}-10-31`);
      expect(manifest.amcStatuses['mahindra-manulife'].latestDisclosureDate).toBe(`${currentYear}-10-31`);
    } finally {
      fetchSpy.mockRestore();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
