import { describe, expect, it, vi } from 'vitest';
import {
  detectDateFromAssetText,
  discoverViaAdvisorKhoj,
  extractLinksFromHtml,
  scoreDisclosureLink,
} from '@/lib/ingestion/disclosureCrawler';

describe('disclosureCrawler', () => {
  it('extracts direct HTML href links and Next.js escaped JSON links while filtering TER/KIM/Top10 noise', () => {
    const html = `
      <!doctype html>
      <html>
        <head><title>Monthly Disclosures</title></head>
        <body>
          <a href="/docs/SID-Scheme-Information.pdf">SID</a>
          <a href="/docs/TER-Commission-Oct-2026.xlsx">TER Disclosure</a>
          <a href="/docs/Top-10-Holdings-Oct-2026.xlsx">Top 10</a>
          <a href="/downloads/Monthly_Portfolio_31_Oct_2026.xlsx">Monthly Portfolio Oct 2026</a>
          <script id="__NEXT_DATA__" type="application/json">
            {"files":["https:\\/\\/files.hdfcfund.com\\/s3fs-public\\/2026-11\\/Monthly%20HDFC%20Flexi%20Cap%20Fund%20-%2031%20October%202026.xlsx"]}
          </script>
        </body>
      </html>
    `;

    const assets = extractLinksFromHtml(html, 'https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio');
    expect(assets.some((a) => a.url.includes('SID-Scheme'))).toBe(false);
    expect(assets.some((a) => a.url.includes('TER-Commission'))).toBe(false);
    expect(assets.some((a) => a.url.includes('Top-10-Holdings'))).toBe(false);

    expect(assets.length).toBe(2);
    expect(assets[0].detectedDate).toBe('2026-10-31');
    expect(assets.some((a) => a.url.includes('Monthly%20HDFC%20Flexi%20Cap%20Fund'))).toBe(true);
  });

  it('scores recent XLSX monthly portfolio links higher than older ZIP/PDF or unrelated docs', () => {
    const recentXlsx = scoreDisclosureLink(
      'https://amc.ppfas.com/downloads/portfolio-disclosure/2026/PPFAS_Monthly_Portfolio_Report_October_31_2026.xls',
    );
    const olderXlsx = scoreDisclosureLink(
      'https://amc.ppfas.com/downloads/portfolio-disclosure/2025/PPFAS_Monthly_Portfolio_Report_October_31_2025.xls',
    );
    const votingDoc = scoreDisclosureLink('https://amc.ppfas.com/downloads/Stewardship-Voting-2026.pdf');

    expect(recentXlsx).toBeGreaterThan(olderXlsx);
    expect(votingDoc).toBe(-1);
  });

  it('parses ddmmyyyy, month-year, and ordinal dates from asset URLs', () => {
    expect(detectDateFromAssetText('all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx')).toBe('2026-10-31');
    expect(detectDateFromAssetText('31102026_abslmf_monthlydisclosure.zip')).toBe('2026-10-31');
    expect(detectDateFromAssetText('Monthly_Portfolio_Report_Oct_2026.xlsx')).toBe('2026-10-31');
  });

  it('extracts external official AMC URLs from AdvisorKhoj index HTML and excludes internal links', async () => {
    const sampleAkHtml = `
      <html><body>
        <a href="https://www.advisorkhoj.com/mutual-funds-research/other.xlsx">Internal noise</a>
        <a href="https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx">SBI Oct 2026</a>
        <a href="https://www.sbimf.com/docs/default-source/scheme-portfolios/all-schemes-monthly-portfolio---as-on-30th-september-2026.xlsx">SBI Sep 2026</a>
      </body></html>
    `;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(sampleAkHtml, { status: 200, headers: { 'content-type': 'text/html' } }),
    );
    try {
      const links = await discoverViaAdvisorKhoj('sbi', 2026);
      expect(links).toHaveLength(2);
      expect(links.every((l) => l.url.includes('sbimf.com'))).toBe(true);
      expect(links[0].detectedDate).toBe('2026-10-31');
      expect(links[0].source).toBe('advisorkhoj');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
