import { NextRequest, NextResponse } from 'next/server';
import { normalizeNavSeries } from '@/lib/finance/quant';
import { getUnifiedCatalog, numericToSifCode, SIF_CODE_OFFSET } from '@/lib/mf/catalog';
import { applyRateLimit } from '@/lib/rateLimit';
import type { MfNavSeriesResponse, MfSchemeMeta, NavPoint } from '@/types/mf';

interface UpstreamNavResponse {
  meta?: Partial<MfSchemeMeta>;
  data?: Array<{ date: string; nav: string }>;
  status?: string;
}

const MAX_STALE_CACHE_ENTRIES = 500;
const staleCache = new Map<number, MfNavSeriesResponse>();

function setLruStaleCache(code: number, payload: MfNavSeriesResponse): void {
  if (staleCache.has(code)) {
    staleCache.delete(code);
  } else if (staleCache.size >= MAX_STALE_CACHE_ENTRIES) {
    const oldest = staleCache.keys().next().value;
    if (oldest !== undefined) staleCache.delete(oldest);
  }
  staleCache.set(code, payload);
}

function getLruStaleCache(code: number): MfNavSeriesResponse | undefined {
  const hit = staleCache.get(code);
  if (!hit) return undefined;
  staleCache.delete(code);
  staleCache.set(code, hit);
  return hit;
}

export const runtime = 'nodejs';
export const revalidate = 21600;

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function parseAmfiDateToNavDate(dateStr: string | undefined): { date: string; rawDate: string } | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  // DD-MM-YYYY
  if (/^\d{2}-\d{2}-\d{4}$/.test(trimmed)) {
    const [dd, mm, yyyy] = trimmed.split('-');
    return { date: `${yyyy}-${mm}-${dd}`, rawDate: trimmed };
  }
  // DD-MMM-YYYY (e.g. 26-Nov-2026)
  const m = trimmed.match(/^(\d{2})-([A-Za-z]{3})-(\d{4})$/);
  if (m) {
    const mm = MONTHS[m[2].toLowerCase()];
    if (mm) {
      return { date: `${m[3]}-${mm}-${m[1]}`, rawDate: `${m[1]}-${mm}-${m[3]}` };
    }
  }
  return null;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> },
) {
  const limited = applyRateLimit(req, { bucket: 'mf-series', limit: 180 });
  if (limited) return limited;

  const { code } = await params;
  const isSifText = /^SIF-\d+$/i.test(code);
  const isNumeric = /^\d+$/.test(code);

  if (!isSifText && !isNumeric) {
    return NextResponse.json(
      { error: `Invalid scheme code "${code}". Expected numeric AMFI code or SIF-XXX.` },
      { status: 400 },
    );
  }

  let schemeCode: number;
  let sifCode: string | null = null;
  if (isSifText) {
    sifCode = code.toUpperCase();
    schemeCode = SIF_CODE_OFFSET + Number.parseInt(sifCode.slice(4), 10);
  } else {
    schemeCode = Number(code);
    if (!Number.isSafeInteger(schemeCode) || schemeCode <= 0) {
      return NextResponse.json(
        { error: `Invalid scheme code "${code}".` },
        { status: 400 },
      );
    }
    sifCode = numericToSifCode(schemeCode);
  }

  // Handle SIF codes natively via AMFI SIF_NAVAll snapshot (with catalog metadata)
  if (sifCode || schemeCode > SIF_CODE_OFFSET) {
    try {
      const catalog = await getUnifiedCatalog();
      const rec =
        (sifCode ? catalog.bySifCode.get(sifCode) : undefined) ?? catalog.byCode.get(schemeCode);
      if (!rec) {
        return NextResponse.json({ error: `SIF scheme ${code} not found.` }, { status: 404 });
      }
      const navSeries: NavPoint[] = [];
      if (rec.latestNav && rec.latestNav > 0) {
        const parsedDate = parseAmfiDateToNavDate(rec.latestDate);
        if (parsedDate) {
          navSeries.push({
            date: parsedDate.date,
            rawDate: parsedDate.rawDate,
            nav: rec.latestNav,
          });
        }
      }
      const payload: MfNavSeriesResponse = {
        meta: {
          fund_house: rec.legalAmcName ?? rec.amcName ?? 'SIF Fund House',
          scheme_type: rec.schemeType ?? 'Open Ended (SIF)',
          scheme_category: rec.category ?? 'Specialized Investment Fund',
          scheme_code: rec.schemeCode,
          scheme_name: rec.schemeName,
          isin_growth: rec.isinGrowth ?? null,
          isin_div_reinvestment: null,
          sif_code: rec.sifCode ?? sifCode,
          segment: 'SIF',
          launch_date: rec.launchDate ?? null,
          min_investment: rec.minInvestment ?? '1000000',
        },
        navSeries,
        fetchedAt: new Date().toISOString(),
        stale: false,
      };
      return NextResponse.json(payload, {
        headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=1800' },
      });
    } catch (err) {
      console.error(`[/api/mf/${code}] SIF lookup failed:`, err);
      return NextResponse.json({ error: 'Failed to resolve SIF scheme' }, { status: 502 });
    }
  }

  try {
    const upstream = await fetch(`https://api.mfapi.in/mf/${schemeCode}`, {
      signal: AbortSignal.timeout(12000),
      next: { revalidate: 21600 },
    });

    if (upstream.status === 404) {
      return NextResponse.json({ error: `Scheme ${schemeCode} not found.` }, { status: 404 });
    }

    if (!upstream.ok) {
      throw new Error(`Upstream ${upstream.status}`);
    }

    const raw: UpstreamNavResponse = await upstream.json();
    const rawCode = Number(raw.meta?.scheme_code ?? 0);
    const rawRows = Array.isArray(raw.data) ? raw.data : [];

    if (!rawCode || rawRows.length === 0) {
      return NextResponse.json({ error: `Scheme ${schemeCode} not found.` }, { status: 404 });
    }

    const navSeries = normalizeNavSeries(rawRows);

    // Enrich with AMFI master metadata (launchDate, minInvestment, legal AMC) if cached
    let catalogMeta = null;
    try {
      const cat = await getUnifiedCatalog();
      catalogMeta = cat.byCode.get(rawCode) ?? null;
    } catch {
      // non-fatal
    }

    const payload: MfNavSeriesResponse = {
      meta: {
        fund_house: raw.meta?.fund_house ?? catalogMeta?.legalAmcName ?? 'Unknown AMC',
        scheme_type: raw.meta?.scheme_type ?? catalogMeta?.schemeType ?? 'Open Ended Schemes',
        scheme_category: raw.meta?.scheme_category ?? catalogMeta?.category ?? 'Uncategorised',
        scheme_code: rawCode,
        scheme_name: raw.meta?.scheme_name ?? catalogMeta?.schemeName ?? `Scheme ${schemeCode}`,
        isin_growth: raw.meta?.isin_growth ?? catalogMeta?.isinGrowth ?? null,
        isin_div_reinvestment: raw.meta?.isin_div_reinvestment ?? null,
        segment: 'MF',
        sif_code: null,
        launch_date: catalogMeta?.launchDate ?? null,
        min_investment: catalogMeta?.minInvestment ?? null,
      },
      navSeries,
      fetchedAt: new Date().toISOString(),
      stale: false,
    };

    setLruStaleCache(schemeCode, payload);

    return NextResponse.json(payload, {
      headers: {
        'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600',
      },
    });
  } catch (err) {
    const fallback = getLruStaleCache(schemeCode);
    if (fallback) {
      return NextResponse.json(
        { ...fallback, stale: true },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=300',
            'X-Cache': 'STALE',
          },
        },
      );
    }
    console.error(`[/api/mf/${code}]`, err);
    return NextResponse.json({ error: 'Failed to fetch NAV series' }, { status: 502 });
  }
}
