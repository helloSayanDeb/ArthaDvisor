import { NextRequest, NextResponse } from 'next/server';
import { getUnifiedCatalog } from '@/lib/mf/catalog';
import { applyRateLimit } from '@/lib/rateLimit';
import type { AmfiCategoryScheme } from '@/types/mf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'mf-categories', limit: 180 });
  if (limited) return limited;

  const categoryFilter = req.nextUrl.searchParams.get('category');
  const planFilter = req.nextUrl.searchParams.get('plan');
  const segmentFilter = (req.nextUrl.searchParams.get('segment') ?? 'all').toLowerCase();

  try {
    const catalog = await getUnifiedCatalog();
    const schemesByCategory: Record<string, AmfiCategoryScheme[]> = {};

    for (const s of catalog.schemes) {
      if (s.active === false || !s.latestNav || s.latestNav <= 0) continue;
      if (segmentFilter !== 'all' && (s.segment ?? 'MF').toLowerCase() !== segmentFilter) continue;

      const rawCategory = s.category || 'Uncategorised';
      const category = s.segment === 'SIF' ? `SIF · ${rawCategory}` : rawCategory;

      if (
        categoryFilter &&
        categoryFilter.toLowerCase() !== 'all' &&
        category.toLowerCase() !== categoryFilter.toLowerCase()
      ) {
        continue;
      }

      if (
        planFilter &&
        planFilter.toLowerCase() !== 'all' &&
        s.planType.toLowerCase() !== planFilter.toLowerCase()
      ) {
        continue;
      }

      if (!schemesByCategory[category]) schemesByCategory[category] = [];
      schemesByCategory[category].push({
        schemeCode: s.schemeCode,
        isinGrowth: s.isinGrowth ?? null,
        schemeName: s.schemeName,
        amcName: s.amcName ?? s.legalAmcName ?? 'Unknown AMC',
        legalAmcName: s.legalAmcName,
        category,
        nav: s.latestNav,
        navDate: s.latestDate ?? '—',
        planType: s.planType,
        optionType: s.optionType,
        segment: s.segment ?? 'MF',
        sifCode: s.sifCode ?? null,
      });
    }

    const categories = Object.keys(schemesByCategory).sort((a, b) => a.localeCompare(b));
    const totalSchemes = categories.reduce((sum, c) => sum + schemesByCategory[c].length, 0);

    return NextResponse.json(
      {
        categories,
        schemesByCategory,
        totalSchemes,
        fetchedAt: catalog.fetchedAt,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600',
        },
      },
    );
  } catch (err) {
    console.error('[/api/mf/categories]', err);
    return NextResponse.json({ error: 'Failed to fetch AMFI categories' }, { status: 502 });
  }
}
