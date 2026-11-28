import { describe, expect, it, vi } from 'vitest';
import {
  detectDateFromAssetText,
  discoverViaAdvisorKhoj,
  discoverViaJsonApi,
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

  it('parses ddmmyyyy, month-year, MonthDD_YYYY, and ordinal dates from asset URLs', () => {
    expect(detectDateFromAssetText('all-schemes-monthly-portfolio---as-on-31st-october-2026.xlsx')).toBe('2026-10-31');
    expect(detectDateFromAssetText('31102026_abslmf_monthlydisclosure.zip')).toBe('2026-10-31');
    expect(detectDateFromAssetText('Monthly_Portfolio_Report_Oct_2026.xlsx')).toBe('2026-10-31');
    expect(detectDateFromAssetText('Portfolio_Aug24_2026.xlsx')).toBe('2026-08-24');
    expect(detectDateFromAssetText('Portfolio_Oct15_2026.xlsx')).toBe('2026-10-15');
    expect(detectDateFromAssetText('Portfolio_Aug31_2026.xlsx')).toBe('2026-08-31');
    expect(detectDateFromAssetText('Portfolio_Oct_2026.xlsx')).toBe('2026-10-31');
    expect(detectDateFromAssetText('Aug31')).toBeNull();
    expect(detectDateFromAssetText('Portfolio_Aug24_2037.xlsx')).toBeNull();
  });

  it('clamps future dates and invalid calendar dates in detectDateFromAssetText', () => {
    const currentYear = new Date().getUTCFullYear();
    const shortCurrent = String(currentYear).slice(-2);
    const nextYear = currentYear + 1;
    const shortNext = String(nextYear).slice(-2);

    // Accepts valid current-year formats
    expect(detectDateFromAssetText(`Monthly_Portfolio_Oct_${currentYear}.xlsx`)).toBe(
      `${currentYear}-10-31`,
    );
    expect(detectDateFromAssetText(`Monthly_Portfolio_Oct_${shortCurrent}.xlsx`)).toBe(
      `${currentYear}-10-31`,
    );
    expect(detectDateFromAssetText(`3112${currentYear}_amc_monthly.xlsx`)).toBe(
      `${currentYear}-12-31`,
    );

    // Rejects future years across ddmmyyyy, 2-digit mY, 4-digit mY, and maturity dates
    expect(detectDateFromAssetText('24072037_zerodha.xlsx')).toBeNull();
    expect(detectDateFromAssetText(`0101${nextYear}_test.xlsx`)).toBeNull();
    expect(detectDateFromAssetText(`Monthly_Portfolio_Jan_${nextYear}.xlsx`)).toBeNull();
    expect(detectDateFromAssetText(`Monthly_Portfolio_Jan_${shortNext}.xlsx`)).toBeNull();
    expect(detectDateFromAssetText('7.18-GOI-24-Jul-2037.xlsx')).toBeNull();

    // Rejects impossible calendar dates in ddmmyyyy and skips to a later valid match if present
    expect(detectDateFromAssetText('31022026_invalid.xlsx')).toBeNull();
    expect(detectDateFromAssetText(`Jan_${nextYear}_Oct_${currentYear}_portfolio.xlsx`)).toBe(
      `${currentYear}-10-31`,
    );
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

  it('excludes overlap, information ratio (IR), scheme dashboard, SEBI transaction report, net asset allocation, AAUM, and half-yearly files', () => {
    const excludedUrls = [
      'https://www.abakkusmf.com/docs/Portfolio_Overlap_31_Oct_2026_AOD_All.xlsx',
      'https://www.abakkusmf.com/docs/IR_Abakkus_Mutual_Fund_26112026.xlsx',
      'https://www.assetmanagement.hsbc.co.in/docs/ir-hsbc-mf-25112026.xlsx',
      'https://www.abakkusmf.com/docs/Abakkus_MF_Scheme_Dashboard_Oct_2026.xlsx',
      'https://carnelianmf.com/docs/SEBI%20TRANSACTION%20REPORT_1611_20112026.xls',
      'https://carnelianmf.com/api/documents/file/SEBI%20TRANSACTION%20REPORT_1611_20112026.xls?prefix=documents%2F01a0c7ec-70f3-7059-a143-544f8e604e61',
      'https://carnelianmf.com/docs/Allocation-of-Net-Asset-by-Region-Oct-2026.xlsx',
      'https://unifimf.com/wp-content/uploads/fund-sheets/FN-Unifi-Liquid-Fund-15112026.xlsx',
      'https://unifimf.com/wp-content/uploads/fund-sheets/Empanelment-data-15-Nov-2026.xlsx',
      'https://example.com/docs/Disclosure-of-Investments-Oct-2026.xlsx',
      'https://example.com/docs/Monthly-AAUM-Oct-2026.pdf',
      'https://example.com/docs/Half-Yearly-Portfolio-Sep-2026.xlsx',
      'https://example.com/docs/Information-Ratio-Oct-2026.xlsx',
    ];
    for (const u of excludedUrls) {
      expect(scoreDisclosureLink(u), `Expected ${u} to be excluded (-1)`).toBe(-1);
    }

    expect(
      scoreDisclosureLink('https://www.abakkusmf.com/docs/Abakkus_MF_October_31_2026_fa2542a31f.xls'),
    ).toBeGreaterThan(0);
    expect(
      scoreDisclosureLink('https://carnelianmf.com/docs/Monthly_Portfolio_Carnelian%20Liquid%20Fund%20(4).xlsx'),
    ).toBeGreaterThan(0);
    expect(
      scoreDisclosureLink('https://unifimf.com/docs/MP-Unifi-Dynamic-Asset-Allocation-Fund-31102026.xlsx'),
    ).toBeGreaterThan(0);
  });

  it('discovers monthly portfolio assets via discoverViaJsonApi for invesco, whiteoak-capital, and nj', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('invescomutualfund.com/api/CompleteMonthlyHoldings')) {
        if (url.includes('classification=equity')) {
          return new Response(
            JSON.stringify([
              {
                Name: 'Invesco India ELSS Tax Saver Fund',
                OctUrl: '/docs/default-source/completes-monthly-holding/elss-tax-saver.xlsx?sfvrsn=1',
                SepUrl: '/docs/default-source/completes-monthly-holding/elss-sep.xlsx',
              },
            ]),
            { status: 200, headers: { 'content-type': 'application/json' } },
          );
        }
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('cms.whiteoakamc.com/api/scheme-portfolios')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                attributes: {
                  scheme_name: 'WhiteOak Capital Arbitrage Fund',
                  doc_name: 'WhiteOak Capital Arbitrage Fund Monthly Portfolio Disclosure - 31st October2026',
                  doc_file: {
                    data: {
                      attributes: {
                        name: 'WOC Arbitrage Fund_Oct 2026.xlsx',
                        url: 'https://content.whiteoakamc.com/WOC_Arbitrage_Fund_Oct_2026.xlsx',
                      },
                    },
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('njmutualfund.com/njmutualfundws/api/njmf-download')) {
        return new Response(
          JSON.stringify({
            title: 'Monthly Portfolio Disclosure',
            sections: [
              {
                name: 'Monthly Portfolio Disclosure 2026-2027',
                files: [
                  {
                    label: 'NJ_MF_Monthly_Portfolio_NJOVERFD_October_2026',
                    url: 'https://www.njmutualfund.com/njmutualfundws/api/download/NJ-MF-Monthly-Portfolio-NJOVERFD-October-2026.XLS',
                  },
                ],
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    try {
      const currentYear = new Date().getUTCFullYear();
      const invesco = await discoverViaJsonApi('invesco');
      expect(invesco.blockedByAntiBot).toBe(false);
      expect(invesco.assets).toHaveLength(2);
      expect(invesco.assets[0].source).toBe('json_api');
      expect(invesco.assets[0].detectedDate).toBe(`${currentYear}-10-31`);
      expect(invesco.assets[0].url).toContain('https://www.invescomutualfund.com/docs/');

      const whiteoak = await discoverViaJsonApi('whiteoak-capital');
      expect(whiteoak.blockedByAntiBot).toBe(false);
      expect(whiteoak.assets).toHaveLength(1);
      expect(whiteoak.assets[0].detectedDate).toBe('2026-10-31');
      expect(whiteoak.assets[0].url).toBe('https://content.whiteoakamc.com/WOC_Arbitrage_Fund_Oct_2026.xlsx');

      const nj = await discoverViaJsonApi('nj');
      expect(nj.blockedByAntiBot).toBe(false);
      expect(nj.assets).toHaveLength(1);
      expect(nj.assets[0].detectedDate).toBe('2026-10-31');
      expect(nj.assets[0].source).toBe('json_api');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('extracts HSBC relative Sitecore extensionless links and IL&FS relative half-yearly opt-in links', () => {
    const hsbcHtml = `
      <a href="-/media/files/attachments/india/mutual-funds/portfolios/document-31102026/hsbc-flexi-cap-fund-31-oct-2026">HSBC Flexi Cap Oct 2026</a>
      <a href="-/media/files/attachments/india/mutual-funds/portfolios/document-31082026/hsbc-flexi-cap-fund-31-aug-2026.xlsx">HSBC Flexi Cap Aug 2026</a>
    `;
    const hsbcAssets = extractLinksFromHtml(
      hsbcHtml,
      'https://www.assetmanagement.hsbc.co.in/en/mutual-funds/investor-resources/information-library',
    );
    expect(hsbcAssets).toHaveLength(2);
    expect(hsbcAssets[0].url).toBe(
      'https://www.assetmanagement.hsbc.co.in/-/media/files/attachments/india/mutual-funds/portfolios/document-31102026/hsbc-flexi-cap-fund-31-oct-2026',
    );
    expect(hsbcAssets[0].detectedDate).toBe('2026-10-31');

    const ilfsHtml = `<a href="otherfile/Half_Yearly_Portfolio_IDF_September_26.xls">Half Yearly Portfolio Sep 2026</a>`;
    expect(extractLinksFromHtml(ilfsHtml, 'https://www.ilfsinfrafund.com/other.html')).toHaveLength(0);
    const ilfsAssets = extractLinksFromHtml(ilfsHtml, 'https://www.ilfsinfrafund.com/other.html', {
      preferredKeywords: ['half-yearly', 'portfolio', 'idf'],
    });
    expect(ilfsAssets).toHaveLength(1);
    expect(ilfsAssets[0].url).toBe(
      'https://www.ilfsinfrafund.com/otherfile/Half_Yearly_Portfolio_IDF_September_26.xls',
    );
    expect(ilfsAssets[0].detectedDate).toBe('2026-09-30');
  });

  it('discovers AlphaGrep Strapi v5 monthly portfolio XLS assets via discoverViaJsonApi', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              title: 'October Report',
              file: {
                name: 'Alpha_Grep_Flexi_Cap_Fund_Monthly_Portfolio_Report_Oct_2026.xls',
                url: '/uploads/Alpha_Grep_Flexi_Cap_Fund_Monthly_Portfolio_Report_Oct_2026_dedb94d139.xls',
              },
              accordian_name: { Name: 'Monthly' },
              scheme: { Name: 'AlphaGrep Flexi Cap Fund' },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    try {
      const ag = await discoverViaJsonApi('alphagrep');
      expect(ag.blockedByAntiBot).toBe(false);
      expect(ag.assets).toHaveLength(1);
      expect(ag.assets[0].url).toBe(
        'https://cmsweb.alphagrepmf.ai/uploads/Alpha_Grep_Flexi_Cap_Fund_Monthly_Portfolio_Report_Oct_2026_dedb94d139.xls',
      );
      expect(ag.assets[0].detectedDate).toBe('2026-10-31');
      expect(ag.assets[0].source).toBe('json_api');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
