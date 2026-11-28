import { describe, expect, it } from 'vitest';
import {
  matchExtractedTitleToAmfiScheme,
  normalizeBaseSchemeTokens,
  type AmfiSchemeCandidate,
} from '@/lib/ingestion/schemeMatcher';

const SAMPLE_AMFI_SCHEMES: AmfiSchemeCandidate[] = [
  {
    schemeCode: 118988,
    schemeName: 'HDFC Flexi Cap Fund - Regular Plan - Growth Option',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF179K01608',
  },
  {
    schemeCode: 118989,
    schemeName: 'HDFC Flexi Cap Fund - Direct Plan - Growth Option',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF179K01UT0',
  },
  {
    schemeCode: 118990,
    schemeName: 'HDFC Flexi Cap Fund - Direct Plan - IDCW Option',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF179K01UU8',
  },
  {
    schemeCode: 118991,
    schemeName: 'HDFC Flexi Cap Fund - Regular Plan - IDCW Payout',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF179K01590',
  },
  {
    schemeCode: 120716,
    schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    category: 'Other Scheme - Index Funds',
    isinGrowth: 'INF789F01XA0',
  },
  {
    schemeCode: 148001,
    schemeName: 'UTI Nifty 100 Index Fund - Direct Plan - Growth',
    category: 'Other Scheme - Index Funds',
    isinGrowth: 'INF789F01ZZ9',
  },
];

describe('schemeMatcher', () => {
  it('normalizes AMC prefix, dates, and plan/option noise uniformly', () => {
    const tokens = normalizeBaseSchemeTokens(
      'Portfolio of HDFC Flexi Cap Fund (An open ended dynamic equity scheme) as on 31-Oct-2026',
      new Set(['hdfc']),
    );
    expect(tokens).toEqual(['flexi', 'cap']);
  });

  it('prefers Direct-Growth canonical schemeCode and collects all Regular/IDCW sibling codes', () => {
    const match = matchExtractedTitleToAmfiScheme(
      'HDFC Flexi Cap Fund (An open ended equity scheme)',
      SAMPLE_AMFI_SCHEMES,
      'hdfc',
    );
    expect(match).not.toBeNull();
    expect(match!.canonicalSchemeCode).toBe(118989);
    expect(match!.siblingSchemeCodes).toEqual(expect.arrayContaining([118988, 118989, 118990, 118991]));
    expect(match!.siblingSchemeCodes).toHaveLength(4);
  });

  it('distinguishes numeric index qualifiers (Nifty 50 vs Nifty 100)', () => {
    const match = matchExtractedTitleToAmfiScheme(
      'UTI Nifty 50 Index Fund',
      SAMPLE_AMFI_SCHEMES,
      'uti',
    );
    expect(match).not.toBeNull();
    expect(match!.canonicalSchemeCode).toBe(120716);
  });

  it('returns null when no scheme meets minimum similarity threshold', () => {
    const match = matchExtractedTitleToAmfiScheme(
      'Totally Unrelated Commodity Arbitrage FOF',
      SAMPLE_AMFI_SCHEMES,
      'hdfc',
    );
    expect(match).toBeNull();
  });
});
