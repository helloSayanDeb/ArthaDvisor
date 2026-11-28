import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';
import type { HoldingsManifest } from '@/types/holdings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const limited = applyRateLimit(req, { bucket: 'holdings-manifest', limit: 180 });
  if (limited) return limited;

  const filePath = path.join(process.cwd(), 'data', 'holdings', 'manifest.json');
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const manifest: HoldingsManifest = JSON.parse(raw);
    return NextResponse.json(manifest, {
      headers: {
        'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600',
      },
    });
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      const emptyManifest: HoldingsManifest = {
        version: '2.0.0',
        generatedAt: new Date().toISOString(),
        lastCheckedAt: new Date().toISOString(),
        cronScheduleIst: '31 18 * * * UTC (00:01 IST)',
        amcStatuses: {},
        schemeIndex: {},
      };
      return NextResponse.json(emptyManifest, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    console.error('[/api/holdings/manifest]', err);
    return NextResponse.json({ error: 'Failed to read manifest' }, { status: 500 });
  }
}
