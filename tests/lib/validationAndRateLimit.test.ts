import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  __resetRateLimitBucketsForTest,
  applyRateLimit,
  checkRateLimit,
} from '@/lib/rateLimit';
import {
  isPositiveIntString,
  isValidAmfiMonth,
  isValidIsoCalendarDate,
} from '@/lib/validation';

describe('API parameter validation', () => {
  it('validates real calendar ISO dates and rejects impossible dates', () => {
    expect(isValidIsoCalendarDate('2026-11-28')).toBe(true);
    expect(isValidIsoCalendarDate('2024-02-29')).toBe(true); // leap year
    expect(isValidIsoCalendarDate('2025-02-29')).toBe(false); // non-leap year
    expect(isValidIsoCalendarDate('2026-02-30')).toBe(false);
    expect(isValidIsoCalendarDate('9999-99-99')).toBe(false);
    expect(isValidIsoCalendarDate('2026-13-01')).toBe(false);
    expect(isValidIsoCalendarDate('1800-01-01')).toBe(false);
    expect(isValidIsoCalendarDate('2026-11-28;drop')).toBe(false);
  });

  it('validates AMFI MM-YYYY months and positive integer IDs', () => {
    expect(isValidAmfiMonth('10-2026')).toBe(true);
    expect(isValidAmfiMonth('01-2020')).toBe(true);
    expect(isValidAmfiMonth('00-2026')).toBe(false);
    expect(isValidAmfiMonth('13-2026')).toBe(false);

    expect(isPositiveIntString('122639')).toBe(true);
    expect(isPositiveIntString('0')).toBe(false);
    expect(isPositiveIntString('-5')).toBe(false);
    expect(isPositiveIntString('12.5')).toBe(false);
    expect(isPositiveIntString('abc')).toBe(false);
  });
});

describe('in-memory IP rate limiter', () => {
  beforeEach(() => {
    __resetRateLimitBucketsForTest();
  });

  function makeReq(ip: string): NextRequest {
    return new NextRequest('http://localhost:3000/api/amfi/nav', {
      headers: { 'x-forwarded-for': ip },
    });
  }

  it('allows up to limit requests and blocks subsequent requests with 429', async () => {
    const req = makeReq('203.0.113.10');
    expect(applyRateLimit(req, { bucket: 'test', limit: 2, windowMs: 60_000 })).toBeNull();
    expect(applyRateLimit(req, { bucket: 'test', limit: 2, windowMs: 60_000 })).toBeNull();

    const blocked = applyRateLimit(req, { bucket: 'test', limit: 2, windowMs: 60_000 });
    expect(blocked).not.toBeNull();
    expect(blocked!.status).toBe(429);
    expect(blocked!.headers.get('Retry-After')).toBeTruthy();

    // Different IP remains unaffected
    const otherIp = makeReq('203.0.113.11');
    expect(applyRateLimit(otherIp, { bucket: 'test', limit: 2, windowMs: 60_000 })).toBeNull();
  });

  it('resets window after windowMs elapses', () => {
    const req = makeReq('198.51.100.7');
    const t0 = 1_700_000_000_000;
    expect(checkRateLimit(req, { bucket: 'win', limit: 1, windowMs: 10_000 }, t0).allowed).toBe(
      true,
    );
    expect(
      checkRateLimit(req, { bucket: 'win', limit: 1, windowMs: 10_000 }, t0 + 1000).allowed,
    ).toBe(false);
    expect(
      checkRateLimit(req, { bucket: 'win', limit: 1, windowMs: 10_000 }, t0 + 10_001).allowed,
    ).toBe(true);
  });
});
