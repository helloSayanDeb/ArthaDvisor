import { NextRequest, NextResponse } from 'next/server';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import { getUnifiedCatalog, searchUnifiedCatalog } from '@/lib/mf/catalog';
import { applyRateLimit } from '@/lib/rateLimit';
import type { MfSchemeSummary } from '@/types/mf';

interface UpstreamSearchItem {
  schemeCode: number;
  schemeName: string;
}

const MAX_FALLBACK_CACHE_ENTRIES = 500;
const fallbackCache = new Map<string, { data: MfSchemeSummary[]; ts: number }>();
const FALLBACK_TTL_MS = 5 * 60 * 1000;

function setLruFallbackCache(key: string, entry: { data: MfSchemeSummary[]; ts: number }): void {
  if (fallbackCache.has(key)) {
    fallbackCache.delete(key);
  } else if (fallbackCache.size >= MAX_FALLBACK_CACHE_ENTRIES) {
    const oldest = fallbackCache.keys().next().value;
    if (oldest !== undefined) fallbackCache.delete(oldest);
  }
  fallbackCache.set(key, entry);
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'mf-search', limit: 180 });
  if (limited) return limited;

  const sp = req.nextUrl.searchParams;
  const q = sp.get('q')?.trim() ?? '';
  const plan = sp.get('plan') ?? 'all';
  const option = sp.get('option') ?? 'all';
  const amc = sp.get('amc') ?? 'all';
  const category = sp.get('category') ?? 'all';
  const segment = sp.get('segment') ?? 'all';
  const activeOnly = sp.get('activeOnly') === '1' || sp.get('activeOnly') === 'true';
  const limitRaw = Number.parseInt(sp.get('limit') ?? '60', 10);
  const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 600) : 60;

  const hasFacetFilter =
    amc !== 'all' || category !== 'all' || segment !== 'all' || sp.get('browse') === '1';

  if (!hasFacetFilter && q.length < 2) {
    return NextResponse.json(
      { error: 'Query parameter "q" must be at least 2 characters.' },
      { status: 400 },
    );
  }

  try {
    const catalog = await getUnifiedCatalog();
    if (catalog.schemes.length > 0) {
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

      return NextResponse.json(
        {
          query: q,
          totalCatalogSchemes: catalog.stats.totalCatalogSchemes,
          results,
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
            'X-Search-Engine': 'unified-catalog',
          },
        },
      );
    }
  } catch (err) {
    console.warn('[/api/mf/search] unified catalog unavailable, falling back:', err);
  }

  // Fallback to direct upstream MFAPI search
  const key = q.toLowerCase();
  let schemes: MfSchemeSummary[] | null = null;
  let cacheStatus = 'MISS';
  const cached = fallbackCache.get(key);
  if (cached && Date.now() - cached.ts < FALLBACK_TTL_MS) {
    schemes = cached.data;
    cacheStatus = 'HIT';
  } else {
    try {
      const upstream = await fetch(
        `https://api.mfapi.in/mf/search?q=${encodeURIComponent(q)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (!upstream.ok) throw new Error(`Upstream MFAPI returned ${upstream.status}`);
      const raw: UpstreamSearchItem[] = await upstream.json();
      schemes = Array.isArray(raw)
        ? raw
            .filter((item) => Number.isFinite(item.schemeCode) && item.schemeCode > 0 && Boolean(item.schemeName))
            .map((item) => {
              const { planType, optionType } = classifySchemeName(item.schemeName);
              return {
                schemeCode: item.schemeCode,
                schemeName: item.schemeName,
                planType,
                optionType,
              };
            })
        : [];
      setLruFallbackCache(key, { data: schemes, ts: Date.now() });
    } catch (err) {
      if (cached) {
        schemes = cached.data;
        cacheStatus = 'STALE';
      } else {
        console.error('[/api/mf/search]', err);
        return NextResponse.json({ error: 'Failed to fetch from MFAPI' }, { status: 502 });
      }
    }
  }

  const results = schemes
    .filter((item) => {
      const matchesPlan = plan === 'all' || item.planType.toLowerCase() === plan.toLowerCase();
      const matchesOption = option === 'all' || item.optionType.toLowerCase() === option.toLowerCase();
      return matchesPlan && matchesOption;
    })
    .slice(0, limit);

  return NextResponse.json(
    { query: q, results },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
        'X-Cache': cacheStatus,
      },
    },
  );
}
