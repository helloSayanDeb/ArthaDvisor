import { NextRequest, NextResponse } from 'next/server';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';
import { getUnifiedCatalog, searchUnifiedCatalog } from '@/lib/mf/catalog';
import { applyRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'mf-catalog', limit: 180 });
  if (limited) return limited;

  const sp = req.nextUrl.searchParams;
  const q = sp.get('q')?.trim() ?? '';
  const plan = sp.get('plan') ?? 'all';
  const option = sp.get('option') ?? 'all';
  const amc = sp.get('amc') ?? 'all';
  const category = sp.get('category') ?? 'all';
  const segment = sp.get('segment') ?? 'all';
  const activeOnly = sp.get('activeOnly') !== '0';
  const limitRaw = Number.parseInt(sp.get('limit') ?? '120', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 600) : 120;

  try {
    const catalog = await getUnifiedCatalog();
    const results = searchUnifiedCatalog(catalog, {
      q,
      plan,
      option,
      amc,
      category,
      segment,
      activeOnly,
      limit,
    });

    const directory = AMC_AND_SIF_DIRECTORY.map((entry) => {
      const schemesForAmc = catalog.schemes.filter((s) => {
        if (s.active === false) return false;
        if ((s.segment ?? 'MF') !== entry.segment) return false;
        const combined = `${s.legalAmcName ?? ''} ${s.amcName ?? ''}`.toLowerCase();
        const shortBase = entry.shortName.replace(/\s*(mutual fund|sif)$/i, '').toLowerCase();
        return (
          combined.includes(entry.legalName.toLowerCase()) ||
          combined.includes(entry.shortName.toLowerCase()) ||
          (shortBase.length >= 3 && combined.includes(shortBase))
        );
      });
      return {
        ...entry,
        schemeCount: schemesForAmc.length,
      };
    });

    return NextResponse.json(
      {
        stats: catalog.stats,
        amcs: catalog.amcs,
        categories: catalog.categories,
        directory,
        results,
        fetchedAt: catalog.fetchedAt,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=1800',
        },
      },
    );
  } catch (err) {
    console.error('[/api/mf/catalog]', err);
    return NextResponse.json({ error: 'Failed to load unified catalog' }, { status: 502 });
  }
}
