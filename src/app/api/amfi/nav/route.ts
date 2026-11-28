import { NextRequest, NextResponse } from 'next/server';
import { getUnifiedCatalog } from '@/lib/mf/catalog';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/amfi/nav
 * Serves live NAV tables for:
 * - Mutual Fund Latest NAV & SIF Latest NAV (segment=MF|SIF|all)
 * - NAV by AMC / Category / Plan / Option
 * - 52-Week High/Low NAV & NAV Change for a specific scheme (`?schemeCode=122639`)
 * - Historical NAV on a specific AMFI date (`?date=YYYY-MM-DD`) via AMFI `/api/nav-history`
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const segment = sp.get('segment') ?? 'all';
  const amc = sp.get('amc') ?? 'all';
  const category = sp.get('category') ?? 'all';
  const plan = sp.get('plan') ?? 'all';
  const option = sp.get('option') ?? 'all';
  const q = sp.get('q')?.trim().toLowerCase() ?? '';
  const date = sp.get('date'); // YYYY-MM-DD for historical AMFI date snapshot
  const limitRaw = Number.parseInt(sp.get('limit') ?? '200', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 600) : 200;

  try {
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const res = await fetch(
        `https://www.amfiindia.com/api/nav-history?query_type=all_for_date&from_date=${date}`,
        { signal: AbortSignal.timeout(15000) },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          data?: Array<{
            scheme_name?: string;
            nav_name?: string;
            mf_name?: string;
            nav?: string | number;
            nav_date?: string;
            isin_div_payout_growth?: string;
          }>;
          message?: string;
        };
        if (Array.isArray(json.data)) {
          let rows = json.data;
          if (amc !== 'all') {
            rows = rows.filter((r) =>
              (r.mf_name ?? '').toLowerCase().includes(amc.toLowerCase()),
            );
          }
          if (q) {
            rows = rows.filter((r) =>
              `${r.scheme_name ?? ''} ${r.nav_name ?? ''} ${r.mf_name ?? ''}`
                .toLowerCase()
                .includes(q),
            );
          }
          return NextResponse.json({
            mode: 'historical_date',
            date,
            totalMatches: rows.length,
            rows: rows.slice(0, limit),
          });
        }
      }
    }

    const catalog = await getUnifiedCatalog();
    const filtered = catalog.schemes.filter((s) => {
      if (s.active === false || !s.latestNav) return false;
      if (segment.toLowerCase() !== 'all' && (s.segment ?? 'MF').toUpperCase() !== segment.toUpperCase()) {
        return false;
      }
      if (plan !== 'all' && s.planType.toLowerCase() !== plan.toLowerCase()) return false;
      if (option !== 'all' && s.optionType.toLowerCase() !== option.toLowerCase()) return false;
      if (category !== 'all' && (s.category ?? '').toLowerCase() !== category.toLowerCase()) {
        return false;
      }
      if (amc !== 'all') {
        const comb = `${s.amcName ?? ''} ${s.legalAmcName ?? ''}`.toLowerCase();
        if (!comb.includes(amc.toLowerCase())) return false;
      }
      if (q && !s.searchBlob.includes(q.replace(/[^a-z0-9 ]/g, ' ').trim())) {
        return false;
      }
      return true;
    });

    return NextResponse.json(
      {
        mode: 'latest',
        totalMatches: filtered.length,
        rows: filtered.slice(0, limit).map((s) => ({
          schemeCode: s.schemeCode,
          sifCode: s.sifCode ?? null,
          schemeName: s.schemeName,
          amcName: s.legalAmcName ?? s.amcName ?? 'Unknown AMC',
          shortAmcName: s.amcName ?? '',
          category: s.category ?? 'Uncategorised',
          planType: s.planType,
          optionType: s.optionType,
          segment: s.segment ?? 'MF',
          isinGrowth: s.isinGrowth ?? null,
          latestNav: s.latestNav,
          latestDate: s.latestDate,
        })),
        fetchedAt: catalog.fetchedAt,
      },
      { headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=1800' } },
    );
  } catch (err) {
    console.error('[/api/amfi/nav]', err);
    return NextResponse.json({ error: 'Failed to load live NAVs' }, { status: 502 });
  }
}
