import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/amfi/ter?mfId=53&month=10-2026
 * Fetches AMFI's Total Expense Ratio (Regular & Direct BER + total TER) JSON feed.
 */
export async function GET(req: NextRequest) {
  const mfId = req.nextUrl.searchParams.get('mfId');
  if (!mfId) {
    return NextResponse.json({ error: 'mfId is required' }, { status: 400 });
  }

  const now = new Date();
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const defaultMonth = `${String(prevMonthDate.getMonth() + 1).padStart(2, '0')}-${prevMonthDate.getFullYear()}`;
  const month = req.nextUrl.searchParams.get('month') ?? defaultMonth;

  try {
    const url = `https://www.amfiindia.com/api/populate-te-rdata-revised?MF_ID=${encodeURIComponent(
      mfId,
    )}&Month=${encodeURIComponent(month)}&strCat=-1&strType=1&page=1&pageSize=10000`;
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!res.ok) {
      return NextResponse.json({ error: `AMFI returned ${res.status}` }, { status: res.status });
    }
    const json = (await res.json()) as { data?: unknown[] };
    return NextResponse.json(
      { mfId, month, rows: json.data ?? [], fetchedAt: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=43200' } },
    );
  } catch (err) {
    console.error('[/api/amfi/ter]', err);
    return NextResponse.json({ error: 'Failed to load AMFI TER data' }, { status: 502 });
  }
}
