import { describe, expect, it } from 'vitest';
import { parseSwpScenarioJson, serializeSwpScenario } from '@/lib/swpScenario';
import { parseXirrPaste, shiftIsoDate } from '@/lib/xirrPaste';
import type { DiversificationSimInput } from '@/types/finance';

describe('XIRR Excel/CSV paste parser & date shifter', () => {
  it('parses tab-separated Excel rows with varied date formats and accounting negatives', () => {
    const raw = [
      'Date\tCashflow',
      '2022-01-15\t-50,000',
      '15-Jan-2023\t(50,000)',
      '15/01/2025\t₹1,32,500',
    ].join('\n');

    const { rows, errors } = parseXirrPaste(raw);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { date: '2022-01-15', amount: -50000 },
      { date: '2023-01-15', amount: -50000 },
      { date: '2025-01-15', amount: 132500 },
    ]);
  });

  it('reports invalid rows without crashing on empty or malformed lines', () => {
    expect(parseXirrPaste('')).toEqual({ rows: [], errors: [] });
    const res = parseXirrPaste('2024-02-30\t1000\nbadline\n2024-03-01\tnotanumber');
    expect(res.rows).toEqual([]);
    expect(res.errors.length).toBe(3);
  });

  it('parses comma-separated CSV rows including Indian comma-grouped amounts and parentheses', () => {
    const raw = [
      '2024-01-15, (1,00,000)',
      '2024-06-15, ₹50,000',
      '"2025-01-15", "1,75,500"',
    ].join('\n');

    const { rows, errors } = parseXirrPaste(raw);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { date: '2024-01-15', amount: -100000 },
      { date: '2024-06-15', amount: 50000 },
      { date: '2025-01-15', amount: 175500 },
    ]);
  });

  it('shifts ISO calendar dates across leap years and guards non-finite or extreme deltas', () => {
    expect(shiftIsoDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftIsoDate('2024-02-29', 1)).toBe('2024-03-01');
    expect(shiftIsoDate('2025-01-01', -1)).toBe('2024-12-31');
    expect(shiftIsoDate('2025-01-01', Number.NaN)).toBe('2025-01-01');
    expect(shiftIsoDate('2025-01-01', 1e12)).toBe('2025-01-01');
  });
});

describe('SWP scenario export/import serializer', () => {
  const sample: DiversificationSimInput = {
    startDate: '2025-04-01',
    swpStartDate: '2028-04-01',
    initialAmount: 10_000_000,
    simulationYears: 15,
    buckets: [
      {
        id: 'b-1',
        label: 'Equity',
        assetClass: 'equity',
        allocationPct: 60,
        expectedReturnPct: 12,
      },
      {
        id: 'b-2',
        label: 'Debt',
        assetClass: 'debt',
        allocationPct: 40,
        expectedReturnPct: 7,
      },
    ],
    enableSwp: true,
    initialMonthlySwp: 50_000,
    annualSwpIncreasePct: 5,
    swpSourceOrder: 'debt_first',
    annualRebalance: true,
    investorSlabRatePct: 30,
    includeCess: true,
    equityLtcgExemptionInr: 125_000,
    taxPaymentMode: 'from_portfolio',
  };

  it('round-trips valid scenarios cleanly', () => {
    const json = serializeSwpScenario(sample);
    const parsed = parseSwpScenarioJson(json);
    expect(parsed).toEqual(sample);
  });

  it('rejects malformed JSON, impossible dates, or empty buckets', () => {
    expect(() => parseSwpScenarioJson('{bad json')).toThrow(/Invalid JSON/);
    expect(() =>
      parseSwpScenarioJson(JSON.stringify({ ...sample, startDate: '2025-02-30' })),
    ).toThrow(/startDate/);
    expect(() =>
      parseSwpScenarioJson(JSON.stringify({ ...sample, buckets: [] })),
    ).toThrow(/buckets/);
  });
});
