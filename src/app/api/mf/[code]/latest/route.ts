import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const revalidate = 3600;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ code: string }> }
) {
  const limited = applyRateLimit(req, { bucket: 'mf-latest', limit: 180 });
  if (limited) return limited;

  const { code } = await params;
  if (!/^\d+$/.test(code)) {
    return NextResponse.json(
      { error: `Invalid scheme code "${code}". Expected numeric AMFI code.` },
      { status: 400 },
    );
  }
  const schemeCode = Number(code);
  if (!Number.isSafeInteger(schemeCode) || schemeCode <= 0) {
    return NextResponse.json({ error: 'Invalid scheme code' }, { status: 400 });
  }

  try {
    const upstream = await fetch(`https://api.mfapi.in/mf/${schemeCode}/latest`, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 3600 },
    });
    if (!upstream.ok) {
      return NextResponse.json({ error: `upstream ${upstream.status}` }, { status: upstream.status });
    }
    const data = (await upstream.json()) as {
      meta?: { scheme_code?: number };
      data?: unknown[];
    };
    const rawCode = Number(data?.meta?.scheme_code ?? 0);
    if (!rawCode || !Array.isArray(data?.data) || data.data.length === 0) {
      return NextResponse.json({ error: `Scheme ${schemeCode} not found.` }, { status: 404 });
    }
    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600' },
    });
  } catch (err) {
    console.error(`[/api/mf/${code}/latest]`, err);
    return NextResponse.json({ error: 'Failed to fetch latest NAV' }, { status: 502 });
  }
}
