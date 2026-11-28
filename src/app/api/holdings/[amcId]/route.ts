import fs from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { applyRateLimit } from '@/lib/rateLimit';
import type { FundHoldingsDocument, HoldingsManifest } from '@/types/holdings';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface AmcShardedFile {
  amcId: string;
  disclosureDate: string;
  schemes: FundHoldingsDocument[];
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ amcId: string }> },
) {
  const limited = applyRateLimit(req, { bucket: 'holdings-amc', limit: 180 });
  if (limited) return limited;

  const { amcId: rawKey } = await params;
  const key = decodeURIComponent(rawKey).trim();

  if (!/^[a-z0-9_-]{1,64}$/i.test(key)) {
    return NextResponse.json({ error: 'Invalid holdings identifier' }, { status: 400 });
  }

  const holdingsDir = path.join(process.cwd(), 'data', 'holdings');

  // Numeric schemeCode lookup via manifest schemeIndex
  if (/^\d+$/.test(key)) {
    try {
      const manifestRaw = await fs.readFile(path.join(holdingsDir, 'manifest.json'), 'utf-8');
      const manifest: HoldingsManifest = JSON.parse(manifestRaw);
      const indexEntry = manifest.schemeIndex[key];
      if (!indexEntry) {
        return NextResponse.json(
          { error: `Holdings for scheme ${key} not found.` },
          { status: 404 },
        );
      }

      const lookupCode = indexEntry.canonicalSchemeCode ?? Number(key);
      const amcRaw = await fs.readFile(path.join(holdingsDir, `${indexEntry.amcId}.json`), 'utf-8');
      const parsed = JSON.parse(amcRaw) as AmcShardedFile | FundHoldingsDocument;
      if ('schemes' in parsed && Array.isArray(parsed.schemes)) {
        const doc = parsed.schemes.find((s) => s.schemeCode === lookupCode);
        if (doc) {
          const responseDoc: FundHoldingsDocument =
            lookupCode !== Number(key)
              ? {
                  ...doc,
                  schemeCode: indexEntry.schemeCode,
                  schemeName: indexEntry.schemeName,
                  isinGrowth: indexEntry.isinGrowth ?? doc.isinGrowth,
                }
              : doc;
          return NextResponse.json(responseDoc, {
            headers: {
              'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
            },
          });
        }
      } else if ('schemeCode' in parsed && parsed.schemeCode === lookupCode) {
        const responseDoc: FundHoldingsDocument =
          lookupCode !== Number(key)
            ? {
                ...parsed,
                schemeCode: indexEntry.schemeCode,
                schemeName: indexEntry.schemeName,
                isinGrowth: indexEntry.isinGrowth ?? parsed.isinGrowth,
              }
            : parsed;
        return NextResponse.json(responseDoc, {
          headers: {
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        });
      }

      return NextResponse.json(
        { error: `Holdings for scheme ${key} not found.` },
        { status: 404 },
      );
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return NextResponse.json(
          { error: `Holdings for scheme ${key} not found.` },
          { status: 404 },
        );
      }
      console.error(`[/api/holdings/${key}]`, err);
      return NextResponse.json({ error: 'Failed to read scheme holdings' }, { status: 500 });
    }
  }

  // AMC slug lookup
  const amcSlug = key.toLowerCase();
  try {
    const raw = await fs.readFile(path.join(holdingsDir, `${amcSlug}.json`), 'utf-8');
    const parsed = JSON.parse(raw) as AmcShardedFile | FundHoldingsDocument;
    if ('schemes' in parsed && Array.isArray(parsed.schemes)) {
      return NextResponse.json(
        {
          amcId: parsed.amcId ?? amcSlug,
          disclosureDate: parsed.disclosureDate,
          schemes: parsed.schemes,
        },
        {
          headers: {
            'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        },
      );
    }
    return NextResponse.json(parsed, {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    });
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return NextResponse.json(
        { error: `Holdings not found for AMC: ${amcSlug}` },
        { status: 404 },
      );
    }
    console.error(`[/api/holdings/${amcSlug}]`, err);
    return NextResponse.json({ error: 'Failed to read holdings' }, { status: 500 });
  }
}
