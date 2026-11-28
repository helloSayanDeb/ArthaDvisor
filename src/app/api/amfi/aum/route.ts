import { NextRequest, NextResponse } from 'next/server';
import { getUnifiedCatalog } from '@/lib/mf/catalog';
import { applyRateLimit } from '@/lib/rateLimit';
import { isPositiveIntString } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/amfi/aum
 * - Default (no params): returns FY list, periods for latest FY, and AMC-wise AAUM (₹ Lakhs -> ₹ Cr).
 * - ?mode=schemewise&mfId=22&type=Categorywise|Typewise : proxies AMFI scheme-wise AAUM!
 */
export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'amfi-aum', limit: 90 });
  if (limited) return limited;

  const sp = req.nextUrl.searchParams;
  const mode = sp.get('mode') ?? 'amc';
  const fyId = sp.get('fyId')?.trim() ?? null;
  const periodId = sp.get('periodId')?.trim() ?? null;
  const mfId = sp.get('mfId')?.trim() ?? null;
  const strType = sp.get('type') === 'Typewise' ? 'Typewise' : 'Categorywise';

  if (fyId !== null && !isPositiveIntString(fyId)) {
    return NextResponse.json({ error: 'Invalid fyId parameter.' }, { status: 400 });
  }
  if (periodId !== null && !isPositiveIntString(periodId)) {
    return NextResponse.json({ error: 'Invalid periodId parameter.' }, { status: 400 });
  }
  if (mfId !== null && !isPositiveIntString(mfId)) {
    return NextResponse.json({ error: 'Invalid mfId parameter.' }, { status: 400 });
  }

  try {
    if (mode === 'schemewise' && mfId) {
      const qs = new URLSearchParams({ strType, MF_ID: mfId });
      if (fyId) qs.set('fyId', fyId);
      if (periodId) qs.set('periodId', periodId);
      const url = `https://www.amfiindia.com/api/average-aum-schemewise?${qs.toString()}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!res.ok) {
        return NextResponse.json({ error: `AMFI returned ${res.status}` }, { status: res.status });
      }
      const data = await res.json();
      return NextResponse.json(data, {
        headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600' },
      });
    }

    // 1. Fetch financial years
    const fyRes = await fetch('https://www.amfiindia.com/api/average-aum-fundwise', {
      signal: AbortSignal.timeout(10000),
    });
    if (!fyRes.ok) throw new Error(`AMFI FY list returned ${fyRes.status}`);
    const fyJson = (await fyRes.json()) as {
      data?: Array<{ id: number; financial_year: string }>;
    };
    const years = fyJson.data ?? [];
    const targetFyId = fyId ? Number(fyId) : (years[0]?.id ?? 2);

    // 2. Fetch periods for FY (try targetFyId, fall back to FY[1] if FY[0] has no published data yet)
    const perRes = await fetch(
      `https://www.amfiindia.com/api/average-aum-fundwise?fyId=${targetFyId}`,
      { signal: AbortSignal.timeout(10000) },
    );
    const perJson = (await perRes.json()) as {
      data?: { financial_year: string; periods: Array<{ id: number; period: string }> };
    };
    const periods = perJson.data?.periods ?? [];
    const targetPeriodId = periodId ? Number(periodId) : (periods[0]?.id ?? 1);

    // 3. Fetch AMC-wise AAUM rows
    const aumRes = await fetch(
      `https://www.amfiindia.com/api/average-aum-fundwise?fyId=${targetFyId}&periodId=${targetPeriodId}`,
      { signal: AbortSignal.timeout(12000) },
    );
    const aumJson = (await aumRes.json()) as {
      fyId?: string;
      periodId?: string;
      selectedPeriod?: string;
      data?: Array<{
        Sr_No: string;
        MutualFundName: string;
        averageAUM: {
          average_aum_excluding_domestic_including_overseas: number;
          average_aum_fund_of_funds_domestic: number;
        };
      }>;
    };

    // Enrich with active scheme count from unified catalog if available
    let catalog = null;
    try {
      catalog = await getUnifiedCatalog();
    } catch {
      // ignore
    }

    const rows = (aumJson.data ?? []).map((row) => {
      const exclFofLakhs =
        Number(row.averageAUM?.average_aum_excluding_domestic_including_overseas ?? 0);
      const fofLakhs = Number(row.averageAUM?.average_aum_fund_of_funds_domestic ?? 0);
      const totalLakhs = exclFofLakhs + fofLakhs;
      const totalCrores = totalLakhs / 100;
      const schemeCount = catalog
        ? catalog.schemes.filter(
            (s) =>
              s.active !== false &&
              (s.amcName?.toLowerCase() === row.MutualFundName.toLowerCase() ||
                s.legalAmcName?.toLowerCase().includes(
                  row.MutualFundName.replace(/mutual fund/i, '').trim().toLowerCase(),
                )),
          ).length
        : null;

      return {
        amcName: row.MutualFundName,
        aaumExclFofCrores: Number((exclFofLakhs / 100).toFixed(2)),
        aaumFofCrores: Number((fofLakhs / 100).toFixed(2)),
        totalAaumCrores: Number(totalCrores.toFixed(2)),
        activeSchemeCount: schemeCount,
      };
    });

    rows.sort((a, b) => b.totalAaumCrores - a.totalAaumCrores);

    return NextResponse.json(
      {
        financialYears: years,
        periods,
        selectedFyId: targetFyId,
        selectedPeriodId: targetPeriodId,
        selectedPeriodLabel: aumJson.selectedPeriod ?? periods[0]?.period ?? '',
        rows,
        fetchedAt: new Date().toISOString(),
      },
      {
        headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600' },
      },
    );
  } catch (err) {
    console.error('[/api/amfi/aum]', err);
    return NextResponse.json({ error: 'Failed to load AMFI AUM data' }, { status: 502 });
  }
}
