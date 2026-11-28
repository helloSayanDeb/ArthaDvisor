import { NextRequest, NextResponse } from 'next/server';

interface BucketEntry {
  count: number;
  windowStart: number;
}

const MAX_TRACKED_KEYS = 5_000;
const buckets = new Map<string, BucketEntry>();

export interface RateLimitOptions {
  /** Logical route bucket name (e.g. 'amfi-nav', 'mf-series') */
  bucket: string;
  /** Maximum requests per window */
  limit: number;
  /** Window duration in milliseconds (default 60s) */
  windowMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAfterSec: number;
}

export function extractClientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  return '127.0.0.1';
}

export function checkRateLimit(
  req: NextRequest,
  { bucket, limit, windowMs = 60_000 }: RateLimitOptions,
  now = Date.now(),
): RateLimitResult {
  const ip = extractClientIp(req);
  const key = `${bucket}:${ip}`;

  const existing = buckets.get(key);
  if (!existing || now - existing.windowStart >= windowMs) {
    if (buckets.size >= MAX_TRACKED_KEYS) {
      // Evict expired entries first, then oldest FIFO
      for (const [k, entry] of buckets.entries()) {
        if (now - entry.windowStart >= windowMs) {
          buckets.delete(k);
        }
        if (buckets.size < MAX_TRACKED_KEYS) break;
      }
      if (buckets.size >= MAX_TRACKED_KEYS) {
        const oldest = buckets.keys().next().value;
        if (oldest !== undefined) buckets.delete(oldest);
      }
    }
    buckets.set(key, { count: 1, windowStart: now });
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - 1),
      resetAfterSec: Math.ceil(windowMs / 1000),
    };
  }

  existing.count += 1;
  // Refresh LRU order
  buckets.delete(key);
  buckets.set(key, existing);

  const remaining = Math.max(0, limit - existing.count);
  const resetAfterSec = Math.max(
    1,
    Math.ceil((existing.windowStart + windowMs - now) / 1000),
  );

  return {
    allowed: existing.count <= limit,
    limit,
    remaining,
    resetAfterSec,
  };
}

export function applyRateLimit(
  req: NextRequest,
  opts: RateLimitOptions,
): NextResponse | null {
  const res = checkRateLimit(req, opts);
  if (res.allowed) return null;

  return NextResponse.json(
    {
      error: 'Too many requests. Please slow down and retry shortly.',
      retryAfterSec: res.resetAfterSec,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(res.resetAfterSec),
        'X-RateLimit-Limit': String(res.limit),
        'X-RateLimit-Remaining': '0',
      },
    },
  );
}

/** Testing helper to clear in-memory rate limit buckets */
export function __resetRateLimitBucketsForTest(): void {
  buckets.clear();
}
