import { describe, expect, it } from 'vitest';
import {
  computePairwiseStockOverlap,
  computePortfolioXRayBreakdown,
  matchHoldingToDisclosure,
} from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import {
  HOLDINGS_DOC_118989,
  HOLDINGS_DOC_122639,
} from '../e2e/fixtures/holdings';
import { OVERLAPPING_PORTFOLIO_ITEMS } from '../e2e/fixtures/portfolios';

describe('overlapAnalyzer', () => {
  it('computes exact pairwise stock intersection excluding Cash/TREPS and preserves disclosure dates', () => {
    const pairs = computePairwiseStockOverlap([HOLDINGS_DOC_122639, HOLDINGS_DOC_118989]);
    expect(pairs).toHaveLength(1);

    const pair = pairs[0];
    expect(pair.disclosureDateA).toBe('2026-10-31');
    expect(pair.disclosureDateB).toBe('2026-10-31');
    expect(pair.commonStockCount).toBe(7);
    // HDFC Bank (8.4) + ICICI Bank (7.2) + Infosys (5.8) + Reliance (4.9) + Bharti (4.4) + HCL (4.3) + Axis (3.9) = 38.9%
    expect(pair.overlapPct).toBeCloseTo(38.9, 2);
    expect(pair.commonStocks.some((s) => s.isin.startsWith('TREPS'))).toBe(false);
  });

  it('computes weighted market-cap, sector, and aggregate stock concentration across holdings', () => {
    const breakdown = computePortfolioXRayBreakdown(OVERLAPPING_PORTFOLIO_ITEMS, [
      HOLDINGS_DOC_122639,
      HOLDINGS_DOC_118989,
    ]);

    expect(breakdown.mappedCount).toBe(2);
    expect(breakdown.unmappedCount).toBe(1);
    expect(breakdown.latestDisclosureDate).toBe('2026-10-31');
    expect(breakdown.topStocks[0].instrumentName).toBe('HDFC Bank Ltd.');
    expect(breakdown.marketCapSplit.some((c) => c.label === 'Large Cap')).toBe(true);
    expect(breakdown.sectorSplit.some((s) => s.sector === 'Financial Services')).toBe(true);
  });

  it('does not falsely match generic or empty scheme names to arbitrary disclosure documents', () => {
    const matched = matchHoldingToDisclosure(
      {
        id: 'short-1',
        folioNumber: '123',
        schemeCode: null,
        isin: null,
        schemeName: 'Fund',
        amcName: '',
        planType: 'Direct',
        category: 'Equity',
        units: 10,
        nav: 100,
        navDate: '2026-10-31',
        costValue: 1000,
        marketValue: 1000,
        xirrPct: null,
        transactions: [],
      },
      [HOLDINGS_DOC_122639, HOLDINGS_DOC_118989],
    );
    expect(matched).toBeNull();
  });
});
