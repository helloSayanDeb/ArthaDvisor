import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';
import { isPositiveIntString } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/amfi/dividends
 * - ?mode=meta : returns AMFI mutual funds (`populate-mf`) and dividend years (`years/scheme-dividend`)
 * - ?mode=schemes&mfId=53 : returns schemes (`populate-scheme?MF_ID=53`)
 * - ?mfId=53&sdId=11383&year=All : returns historical dividends for the scheme
 */
export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'amfi-dividends', limit: 90 });
  if (limited) return limited;

  const sp = req.nextUrl.searchParams;
  const mode = sp.get('mode') ?? 'query';
  const mfId = sp.get('mfId')?.trim() ?? null;
  const sdId = sp.get('sdId')?.trim() ?? null;
  const year = (sp.get('year') ?? 'All').trim();

  if (mfId !== null && !isPositiveIntString(mfId)) {
    return NextResponse.json({ error: 'Invalid mfId parameter.' }, { status: 400 });
  }
  if (sdId !== null && !isPositiveIntString(sdId)) {
    return NextResponse.json({ error: 'Invalid sdId parameter.' }, { status: 400 });
  }
  if (year !== 'All' && !/^\d{4}$/.test(year)) {
    return NextResponse.json({ error: 'Invalid year parameter.' }, { status: 400 });
  }

  try {
    if (mode === 'meta') {
      const [mfRes, yrRes] = await Promise.all([
        fetch('https://www.amfiindia.com/api/populate-mf', { signal: AbortSignal.timeout(10000) }),
        fetch('https://www.amfiindia.com/api/years/scheme-dividend', {
          signal: AbortSignal.timeout(10000),
        }),
      ]);
      const mfs = mfRes.ok ? await mfRes.json() : [];
      const yrsJson = yrRes.ok ? ((await yrRes.json()) as { years?: Array<string | number> }) : {};
      return NextResponse.json(
        {
          mfs,
          years: yrsJson.years ?? ['All', 2026, 2025, 2024, 2023, 2022, 2021],
        },
        { headers: { 'Cache-Control': 'public, s-maxage=43200' } },
      );
    }

    if (mode === 'schemes' && mfId) {
      const res = await fetch(
        `https://www.amfiindia.com/api/populate-scheme?MF_ID=${encodeURIComponent(mfId)}`,
        { signal: AbortSignal.timeout(10000) },
      );
      if (!res.ok) throw new Error(`AMFI populate-scheme returned ${res.status}`);
      const schemes = await res.json();
      return NextResponse.json(
        { schemes },
        { headers: { 'Cache-Control': 'public, s-maxage=43200' } },
      );
    }

    if (!mfId || !sdId) {
      return NextResponse.json(
        { error: 'mfId and sdId are required query parameters' },
        { status: 400 },
      );
    }

    const url = `https://www.amfiindia.com/api/scheme-dividend?MF_ID=${encodeURIComponent(
      mfId,
    )}&strSDid=${encodeURIComponent(sdId)}&strYear=${encodeURIComponent(year)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) {
      return NextResponse.json({ error: `AMFI returned ${res.status}` }, { status: res.status });
    }
    const payload = await res.json();
    const records = Array.isArray(payload)
      ? (payload[0]?.data ?? payload)
      : (payload?.data ?? []);

    return NextResponse.json(
      { records, mfId, sdId, year, fetchedAt: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=21600, stale-while-revalidate=3600' } },
    );
  } catch (err) {
    console.error('[/api/amfi/dividends]', err);
    return NextResponse.json({ error: 'Failed to load AMFI dividend records' }, { status: 502 });
  }
}
