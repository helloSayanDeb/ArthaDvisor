import { timingSafeEqual } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function constantTimeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function handleSync(req: NextRequest) {
  const authHeader = req.headers.get('authorization') ?? '';
  const secret = process.env.CRON_SECRET ?? '';
  const prefix = 'Bearer ';
  const provided = authHeader.startsWith(prefix) ? authHeader.slice(prefix.length) : '';

  if (!secret || !provided || !constantTimeMatch(provided, secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const dryRun = req.nextUrl.searchParams.get('dryRun') === '1';
  const force = req.nextUrl.searchParams.get('force') === '1';
  const amcParam = req.nextUrl.searchParams.get('amc');
  const amcFilter = amcParam
    ? amcParam
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : undefined;

  try {
    const { syncHoldings } = await import('@/lib/ingestion/holdingsSync');
    const summary = await syncHoldings({ dryRun, force, amcFilter });
    return NextResponse.json({
      ok: true,
      syncedAt: summary.syncedAt,
      dryRun,
      amcCount: summary.amcCount,
      statusCounts: summary.statusCounts,
    });
  } catch (err) {
    console.error('[/api/cron/sync-holdings]', err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return handleSync(req);
}

export async function POST(req: NextRequest) {
  return handleSync(req);
}
