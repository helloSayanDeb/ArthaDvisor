import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';
import { isPositiveIntString, isValidIsoCalendarDate } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/amfi/risk?catId=17&date=2026-10-31
 * Proxies AMFI's statutory risk parameters dataset (`risk-parameter-data-revised`).
 */
export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'amfi-risk', limit: 90 });
  if (limited) return limited;

  const sp = req.nextUrl.searchParams;
  const catId = (sp.get('catId') ?? '17').trim();
  if (!isPositiveIntString(catId)) {
    return NextResponse.json({ error: 'Invalid catId parameter.' }, { status: 400 });
  }

  // Default to last day of previous month
  const now = new Date();
  const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);
  const defaultDate = prevMonthEnd.toISOString().slice(0, 10);
  const date = (sp.get('date') ?? defaultDate).trim();
  if (!isValidIsoCalendarDate(date)) {
    return NextResponse.json(
      { error: 'Invalid date parameter. Expected valid YYYY-MM-DD calendar date.' },
      { status: 400 },
    );
  }

  try {
    const url = `https://www.amfiindia.com/api/risk-parameter-data-revised?strCatId=${encodeURIComponent(
      catId,
    )}&date=${encodeURIComponent(date)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      return NextResponse.json({ error: `AMFI returned ${res.status}` }, { status: res.status });
    }
    const json = await res.json();
    const rows = Array.isArray(json) ? json : [];
    return NextResponse.json(
      { catId, date, rows, message: !Array.isArray(json) ? json?.message : null },
      { headers: { 'Cache-Control': 'public, s-maxage=43200' } },
    );
  } catch (err) {
    console.error('[/api/amfi/risk]', err);
    return NextResponse.json({ error: 'Failed to load AMFI risk parameters' }, { status: 502 });
  }
}
