import { describe, expect, it } from 'vitest';
import {
  classifyCreditQualityTier,
  classifyDebtInstrumentType,
  computeDebtXRayBreakdown,
  isEquityFalsePositive,
  isGenuineDebtOrCashHolding,
} from '@/features/portfolio-xray/helpers/debtXRay';
import {
  computePairwiseStockOverlap,
  computePortfolioXRayBreakdown,
} from '@/features/portfolio-xray/helpers/overlapAnalyzer';
import type { FundHoldingsDocument, StockHolding } from '@/types/holdings';
import type { PortfolioHoldingItem } from '@/types/portfolio';

function makeStock(partial: Partial<StockHolding>): StockHolding {
  return {
    isin: 'INE001A07001',
    instrumentName: 'Sample Debt Instrument',
    sector: 'CRISIL AAA',
    marketCap: 'Debt / Sovereign',
    weightPct: 10,
    ...partial,
  };
}

function makeHolding(partial: Partial<PortfolioHoldingItem>): PortfolioHoldingItem {
  return {
    id: 'h-1',
    folioNumber: '1001',
    schemeCode: 100001,
    isin: 'INF000000001',
    schemeName: 'Sample Debt Fund - Direct Plan - Growth',
    amcName: 'Sample AMC',
    planType: 'Direct',
    category: 'Debt Scheme - Short Duration Fund',
    units: 1000,
    nav: 100,
    navDate: '2026-10-31',
    costValue: 90000,
    marketValue: 100000,
    xirrPct: null,
    transactions: [],
    ...partial,
  };
}

function makeDoc(
  schemeCode: number,
  schemeName: string,
  holdings: StockHolding[],
): FundHoldingsDocument {
  return {
    schemeCode,
    schemeName,
    amcId: 'sample',
    amcName: 'Sample AMC',
    category: 'Debt Scheme',
    disclosureDate: '2026-10-31',
    sourceLabel: 'SEBI Monthly Portfolio Disclosure (Sample)',
    lastCheckedAt: '2026-11-27T18:35:00.000Z',
    verification: {
      passed: true,
      score: 98,
      totalEquityPct: 0,
      totalWeightPct: 100,
      validIsinRatio: 1,
      warnings: [],
    },
    holdings,
  };
}

describe('debtXRay analytics & equity false-positive guards', () => {
  it('classifies Sovereign, AAA, AA+ (distinct from AA), AA & Below / Unrated, A1+, and Cash/TREPS accurately', () => {
    expect(
      classifyCreditQualityTier(
        makeStock({ isin: 'IN0020260025', instrumentName: '7.18% GOI 2033', sector: 'Sovereign' }),
      ),
    ).toBe('Sovereign');
    expect(
      classifyCreditQualityTier(
        makeStock({ isin: 'IN3120170078', instrumentName: 'Tamil Nadu SDL 2027', sector: 'Sovereign' }),
      ),
    ).toBe('Sovereign');
    expect(
      classifyCreditQualityTier(
        makeStock({ isin: 'IN002026X248', instrumentName: '91D T-Bill', sector: 'SOVEREIGN' }),
      ),
    ).toBe('Sovereign');
    expect(
      classifyCreditQualityTier(
        makeStock({ isin: 'IN002026Y154', instrumentName: '182D T-Bill', sector: 'SOV' }),
      ),
    ).toBe('Sovereign');

    // AAA formats
    for (const sector of [
      'CRISIL AAA',
      'ICRA - AAA',
      '[ICRA]AAA',
      'CRISIL AAA(SO)',
      'CARE AAA(CE)',
      'BRICKWORK AAA(CE)',
    ]) {
      expect(classifyCreditQualityTier(makeStock({ sector }))).toBe('AAA');
    }

    // AA+ must NOT fall into AA
    for (const sector of ['CRISIL AA+', '[ICRA]AA+', 'CARE-AA+', 'AA+']) {
      expect(classifyCreditQualityTier(makeStock({ sector }))).toBe('AA+');
    }

    // AA & Below / Unrated
    for (const sector of [
      'CRISIL AA',
      'IND AA-',
      'CARE AA-',
      'CRISIL A+(CE)',
      '[ICRA]A-',
      'CARE BBB+',
      'ICRA D',
      'UNRATED UNRT',
      'Other',
    ]) {
      expect(classifyCreditQualityTier(makeStock({ sector }))).toBe('AA & Below / Unrated');
    }

    // A1+ / Short-Term (with + boundary and space variants)
    for (const sector of ['CRISIL A1+', 'CARE A1 +', '[ICRA]A1+', 'A1+', 'IND P1+', 'F1+']) {
      expect(classifyCreditQualityTier(makeStock({ sector }))).toBe('A1+ / Short-Term');
    }

    // Cash / TREPS / Reverse Repo
    expect(
      classifyCreditQualityTier(
        makeStock({
          isin: 'TREPS0000001',
          instrumentName: 'TREPS',
          sector: 'Cash & Equivalents',
          marketCap: 'Cash / TREPS',
        }),
      ),
    ).toBe('Cash / TREPS / Reverse Repo');
    expect(
      classifyCreditQualityTier(
        makeStock({
          isin: 'INE999A07001',
          instrumentName: '5.85% Corporate Bond Repo (MD 02-11-2026)',
          sector: 'CRISIL AAA',
        }),
      ),
    ).toBe('Cash / TREPS / Reverse Repo');
    expect(
      classifyCreditQualityTier(
        makeStock({
          isin: 'CASH00001',
          instrumentName: 'Clearing Corporation of India Ltd',
          sector: 'Other',
        }),
      ),
    ).toBe('Cash / TREPS / Reverse Repo');
    expect(
      classifyCreditQualityTier(
        makeStock({
          isin: 'CASH00002',
          instrumentName: 'Net Current Assets',
          sector: 'Other',
        }),
      ),
    ).toBe('Cash / TREPS / Reverse Repo');
  });

  it('classifies CP, CD, Sovereign, CDMDF/Debt FoF, TREPS/Cash, and Corporate Bonds accurately', () => {
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE800X14523', instrumentName: 'Bajaj Finance Ltd', sector: 'CRISIL A1+' }),
      ),
    ).toBe('Commercial Paper (CP)');
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE123AD4001', instrumentName: 'HDFC Securities', sector: 'ICRA A1+' }),
      ),
    ).toBe('Commercial Paper (CP)');
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE000A00001', instrumentName: 'NABARD CP 01-Jan-2027', sector: 'CRISIL A1+' }),
      ),
    ).toBe('Commercial Paper (CP)');

    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE261F16AK6', instrumentName: 'NABARD', sector: 'CRISIL A1+' }),
      ),
    ).toBe('Certificate of Deposit (CD)');
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE237AD6158', instrumentName: 'Kotak Mahindra Bank', sector: 'CRISIL A1+' }),
      ),
    ).toBe('Certificate of Deposit (CD)');
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE000A00002', instrumentName: 'SIDBI CD 10-Nov-2026', sector: 'CRISIL A1+' }),
      ),
    ).toBe('Certificate of Deposit (CD)');

    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'IN0020260025', instrumentName: '7.18% GOI CD Series 2033', sector: 'Sovereign' }),
      ),
    ).toBe('Sovereign / G-Sec / SDL / T-Bill');

    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INF0RQ622028', instrumentName: 'CDMDF Class A2', sector: 'Other' }),
      ),
    ).toBe('CDMDF / Debt FoF');
    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INF789F1A538', instrumentName: 'MF UNITS UTI - CORPORATE BOND FUND', sector: '-' }),
      ),
    ).toBe('CDMDF / Debt FoF');
    expect(
      classifyDebtInstrumentType(
        makeStock({
          isin: 'INF109KC18O0',
          instrumentName: 'ICICI Prudential Nifty 10 Year Benchmark G-Sec ETF',
          sector: 'Capital Markets',
        }),
      ),
    ).toBe('Sovereign / G-Sec / SDL / T-Bill');

    expect(
      classifyDebtInstrumentType(
        makeStock({ isin: 'INE001A07SW3', instrumentName: '7.90% HDFC Bank NCD', sector: 'CRISIL AAA' }),
      ),
    ).toBe('Corporate Bonds / NCDs');
  });

  it('rejects equity false-positives tagged Debt / Sovereign and keeps them in equity analytics', () => {
    const ptcIndustries = makeStock({
      isin: 'INE596F01018',
      instrumentName: 'PTC Industries Ltd.',
      sector: 'Industrial Products',
      marketCap: 'Debt / Sovereign',
      weightPct: 4,
    });
    const ptcIndia = makeStock({
      isin: 'INE877F01012',
      instrumentName: 'PTC India Ltd.',
      sector: 'Power',
      marketCap: 'Debt / Sovereign',
      weightPct: 3,
    });
    const spectrum = makeStock({
      isin: 'IN801EO01011',
      instrumentName: 'Spectrum Electrical Industries Limited.',
      sector: 'Industrial Manufacturing',
      marketCap: 'Debt / Sovereign',
      weightPct: 2,
    });
    const veeva = makeStock({
      isin: 'US9224751084',
      instrumentName: 'VEEVA SYSTEMS INC',
      sector: 'Health Care Technology',
      marketCap: 'Debt / Sovereign',
      weightPct: 5,
    });
    const medTech = makeStock({
      isin: 'US0000000012',
      instrumentName: 'Boston Scientific Corp',
      sector: 'Health Care Equipment',
      marketCap: 'Debt / Sovereign',
      weightPct: 3,
    });

    for (const fp of [ptcIndustries, ptcIndia, spectrum, veeva, medTech]) {
      expect(isEquityFalsePositive(fp)).toBe(true);
      expect(isGenuineDebtOrCashHolding(fp)).toBe(false);
    }

    // Genuine debt must NOT be flagged as false positive
    const realNcd = makeStock({
      isin: 'INE001A07SW3',
      instrumentName: '7.90% REC Ltd NCD',
      sector: 'CRISIL AAA',
      marketCap: 'Debt / Sovereign',
      weightPct: 25,
    });
    expect(isEquityFalsePositive(realNcd)).toBe(false);
    expect(isGenuineDebtOrCashHolding(realNcd)).toBe(true);

    const docA = makeDoc(100001, 'Flexi Equity A', [
      makeStock({
        isin: 'INE040A01034',
        instrumentName: 'HDFC Bank Ltd.',
        sector: 'Financial Services',
        marketCap: 'Large Cap',
        weightPct: 60,
      }),
      ptcIndustries,
      veeva,
      realNcd,
      makeStock({
        isin: 'TREPS0000001',
        instrumentName: 'TREPS',
        sector: 'Cash & Equivalents',
        marketCap: 'Cash / TREPS',
        weightPct: 6,
      }),
    ]);

    const docB = makeDoc(100002, 'Flexi Equity B', [
      makeStock({
        isin: 'INE040A01034',
        instrumentName: 'HDFC Bank Ltd.',
        sector: 'Financial Services',
        marketCap: 'Large Cap',
        weightPct: 50,
      }),
      { ...ptcIndustries, weightPct: 2.5 },
      { ...medTech, weightPct: 47.5 },
    ]);

    const pairs = computePairwiseStockOverlap([docA, docB]);
    expect(pairs).toHaveLength(1);
    // HDFC Bank (50%) + PTC Industries false-positive equity (2.5%) = 52.5%
    expect(pairs[0].commonStocks.some((s) => s.isin === 'INE596F01018')).toBe(true);
    expect(pairs[0].overlapPct).toBeCloseTo(52.5, 2);
  });

  it('prevents debt credit ratings from polluting equity sectorSplit while computing weighted multi-fund debt X-Ray', () => {
    const equityFund = makeHolding({
      id: 'eq-1',
      schemeCode: 100010,
      schemeName: 'Alpha Equity Fund',
      marketValue: 100000,
    });
    const debtFund = makeHolding({
      id: 'debt-1',
      schemeCode: 100020,
      schemeName: 'Alpha Liquid & Corporate Bond Fund',
      marketValue: 200000,
    });

    const equityDoc = makeDoc(100010, 'Alpha Equity Fund', [
      makeStock({
        isin: 'INE040A01034',
        instrumentName: 'HDFC Bank Ltd.',
        sector: 'Financial Services',
        marketCap: 'Large Cap',
        weightPct: 86,
      }),
      makeStock({
        isin: 'INE596F01018',
        instrumentName: 'PTC Industries Ltd.',
        sector: 'Industrial Products',
        marketCap: 'Debt / Sovereign',
        weightPct: 4,
      }),
      makeStock({
        isin: 'TREPS0000001',
        instrumentName: 'TREPS / Cash',
        sector: 'Cash & Equivalents',
        marketCap: 'Cash / TREPS',
        weightPct: 10,
      }),
    ]);

    const debtDoc = makeDoc(100020, 'Alpha Liquid & Corporate Bond Fund', [
      makeStock({
        isin: 'IN0020260025',
        instrumentName: '7.18% GOI 2033',
        sector: 'Sovereign',
        marketCap: 'Debt / Sovereign',
        weightPct: 30,
      }),
      makeStock({
        isin: 'INE020B07011',
        instrumentName: '7.85% REC Ltd NCD',
        sector: 'CRISIL AAA',
        marketCap: 'Debt / Sovereign',
        weightPct: 25,
      }),
      makeStock({
        isin: 'INE111A07022',
        instrumentName: '8.40% Tata Motors NCD',
        sector: 'CRISIL AA+',
        marketCap: 'Debt / Sovereign',
        weightPct: 15,
      }),
      makeStock({
        isin: 'INE222A07033',
        instrumentName: '9.10% Shriram Finance NCD',
        sector: 'IND AA-',
        marketCap: 'Debt / Sovereign',
        weightPct: 10,
      }),
      makeStock({
        isin: 'INE800X14523',
        instrumentName: 'Bajaj Finance CP',
        sector: 'CRISIL A1+',
        marketCap: 'Debt / Sovereign',
        weightPct: 10,
      }),
      makeStock({
        isin: 'INE237AD6158',
        instrumentName: 'Kotak Mahindra Bank CD',
        sector: 'CRISIL A1+',
        marketCap: 'Debt / Sovereign',
        weightPct: 5,
      }),
      makeStock({
        isin: 'TREPS0000001',
        instrumentName: 'TREPS / Cash',
        sector: 'Cash & Equivalents',
        marketCap: 'Cash / TREPS',
        weightPct: 5,
      }),
    ]);

    const breakdown = computePortfolioXRayBreakdown([equityFund, debtFund], [equityDoc, debtDoc]);

    // Equity sectorSplit must contain Financial Services & Industrial Products ONLY — zero debt ratings
    const sectors = breakdown.sectorSplit.map((s) => s.sector);
    expect(sectors).toContain('Financial Services');
    expect(sectors).toContain('Industrial Products');
    expect(sectors).not.toContain('CRISIL AAA');
    expect(sectors).not.toContain('Sovereign');
    expect(sectors).not.toContain('Cash & Equivalents');
    expect(sectors).not.toContain('CRISIL A1+');

    // Debt sleeve = 10% of 100k (10,000) + 100% of 200k (200,000) = 210,000 out of 300,000 (70%)
    const { debtXRay } = breakdown;
    expect(debtXRay.debtSleeveValue).toBeCloseTo(210000, 2);
    expect(debtXRay.debtSleevePctOfPortfolio).toBeCloseTo(70, 2);
    expect(debtXRay.mappedDebtFundCount).toBe(2);

    // Breakdown of 210,000 debt sleeve:
    // Sovereign: 60,000 (28.57%)
    // AAA: 50,000 (23.81%)
    // AA+: 30,000 (14.29%)
    // AA & Below / Unrated: 20,000 (9.52%)
    // A1+ (CP 20,000 + CD 10,000): 30,000 (14.29%)
    // Cash / TREPS: 10,000 + 10,000 = 20,000 (9.52%)
    expect(debtXRay.sovereignWeightPctOfDebt).toBeCloseTo((60000 / 210000) * 100, 2);
    expect(debtXRay.aaPlusPctOfDebt).toBeCloseTo((30000 / 210000) * 100, 2);
    expect(debtXRay.belowAaPlusPctOfDebt).toBeCloseTo((20000 / 210000) * 100, 2);
    expect(debtXRay.highGradePctOfDebt).toBeCloseTo((160000 / 210000) * 100, 2);
    expect(debtXRay.cpWeightPctOfDebt).toBeCloseTo((20000 / 210000) * 100, 2);
    expect(debtXRay.cdWeightPctOfDebt).toBeCloseTo((10000 / 210000) * 100, 2);
    expect(debtXRay.trepsCashWeightPctOfDebt).toBeCloseTo((20000 / 210000) * 100, 2);

    // TREPS appears across both funds -> fundCount === 2
    const trepsRow = debtXRay.topDebtHoldings.find((h) => h.isin === 'TREPS0000001');
    expect(trepsRow?.fundCount).toBe(2);
    expect(trepsRow?.exposureInr).toBeCloseTo(20000, 2);
  });

  it('returns zeroed DebtXRaySummary when portfolio has zero genuine debt/cash holdings', () => {
    const eqHolding = makeHolding({ id: 'eq-only', schemeCode: 100099, marketValue: 50000 });
    const eqDoc = makeDoc(100099, 'Pure Equity', [
      makeStock({
        isin: 'INE040A01034',
        instrumentName: 'HDFC Bank Ltd.',
        sector: 'Financial Services',
        marketCap: 'Large Cap',
        weightPct: 100,
      }),
    ]);
    const summary = computeDebtXRayBreakdown([{ holding: eqHolding, doc: eqDoc }], 50000);
    expect(summary.debtSleeveValue).toBe(0);
    expect(summary.mappedDebtFundCount).toBe(0);
    expect(summary.creditQualitySplit).toEqual([]);
    expect(summary.instrumentSplit).toEqual([]);
    expect(summary.topDebtHoldings).toEqual([]);
  });

  it('ignores non-positive marketValue/weightPct rows and aggregates CDMDF / Debt FoF exposures', () => {
    const debtHolding = makeHolding({ id: 'd-edge', schemeCode: 100088, marketValue: 100000 });
    const zeroHolding = makeHolding({ id: 'd-zero', schemeCode: 100089, marketValue: 0 });
    const doc = makeDoc(100088, 'Corporate Bond + CDMDF', [
      makeStock({
        isin: 'INF0RQ622028',
        instrumentName: 'CDMDF Class A2',
        sector: 'Other',
        marketCap: 'Debt / Sovereign',
        weightPct: 0.25,
      }),
      makeStock({
        isin: 'INE001A07SW3',
        instrumentName: 'Zero Weight Bond',
        sector: 'CRISIL AAA',
        marketCap: 'Debt / Sovereign',
        weightPct: 0,
      }),
    ]);
    const zeroDoc = makeDoc(100089, 'Zero Value Fund', [
      makeStock({
        isin: 'IN0020260025',
        instrumentName: '7.18% GOI 2033',
        sector: 'Sovereign',
        marketCap: 'Debt / Sovereign',
        weightPct: 100,
      }),
    ]);

    const summary = computeDebtXRayBreakdown(
      [
        { holding: debtHolding, doc },
        { holding: zeroHolding, doc: zeroDoc },
      ],
      100000,
    );

    expect(summary.debtSleeveValue).toBeCloseTo(250, 2);
    expect(summary.mappedDebtFundCount).toBe(1);
    expect(summary.instrumentSplit[0]?.instrumentType).toBe('CDMDF / Debt FoF');
    expect(summary.creditQualitySplit[0]?.tier).toBe('CDMDF / Debt FoF Units');
    expect(summary.belowAaPlusPctOfDebt).toBe(0);
    expect(summary.highGradePctOfDebt).toBe(0);
    expect(summary.topDebtHoldings).toHaveLength(1);
    expect(summary.topDebtHoldings[0]?.isin).toBe('INF0RQ622028');
  });

  it('catches equity stocks leaking via Cash / TREPS while preserving genuine synthetic repo/TREPS rows (Challenge 2)', () => {
    const radiantCash = makeStock({
      isin: 'INE855R01021',
      instrumentName: 'EQ - RADIANT CASH MANAGEMENT SERVICES LTD',
      sector: 'Commercial Services & Supplies',
      marketCap: 'Cash / TREPS',
      weightPct: 4.15,
    });
    const gsecRepo = makeStock({
      isin: 'GSECREPO1179',
      instrumentName: 'Clearing Corporation of India Ltd',
      sector: 'Cash & Equivalents',
      marketCap: 'Cash / TREPS',
      weightPct: 0.35,
    });
    const sbiTreps = makeStock({
      isin: 'TREP02112026',
      instrumentName: 'TREPS 02-11-2026-2',
      sector: 'Sovereign',
      marketCap: 'Cash / TREPS',
      weightPct: 2.22,
    });

    expect(isEquityFalsePositive(radiantCash)).toBe(true);
    expect(isGenuineDebtOrCashHolding(radiantCash)).toBe(false);

    expect(isEquityFalsePositive(gsecRepo)).toBe(false);
    expect(isGenuineDebtOrCashHolding(gsecRepo)).toBe(true);
    expect(classifyCreditQualityTier(gsecRepo)).toBe('Cash / TREPS / Reverse Repo');

    expect(isEquityFalsePositive(sbiTreps)).toBe(false);
    expect(isGenuineDebtOrCashHolding(sbiTreps)).toBe(true);
    expect(classifyCreditQualityTier(sbiTreps)).toBe('Cash / TREPS / Reverse Repo');

    const holding = makeHolding({ id: 'uti-120728', schemeCode: 120728, marketValue: 100000 });
    const doc = makeDoc(120728, 'UTI Mixed Fund', [radiantCash, gsecRepo]);
    const breakdown = computePortfolioXRayBreakdown([holding], [doc]);

    expect(breakdown.debtXRay.topDebtHoldings.some((d) => d.isin === 'INE855R01021')).toBe(false);
    expect(breakdown.debtXRay.debtSleeveValue).toBeCloseTo(350, 2);
    expect(breakdown.topStocks.some((s) => s.isin === 'INE855R01021')).toBe(true);
    expect(breakdown.sectorSplit.some((s) => s.sector === 'Commercial Services & Supplies')).toBe(true);
  });

  it('does not promote state-guaranteed corporate INE bonds with explicit ratings to Sovereign (Challenge 3)', () => {
    const uppcl = makeStock({
      isin: 'INE540P07475',
      instrumentName: 'U P Power Corporation Ltd ( Guaranteed By UP State Government ) **',
      sector: 'CRISIL A+(CE)',
      marketCap: 'Debt / Sovereign',
      weightPct: 10,
    });
    const unratedStateCorp = makeStock({
      isin: 'INE540P07999',
      instrumentName: 'State Corp Power Ltd ( Guaranteed By State Government )',
      sector: 'Other',
      marketCap: 'Debt / Sovereign',
      weightPct: 5,
    });

    expect(classifyCreditQualityTier(uppcl)).toBe('AA & Below / Unrated');
    expect(classifyDebtInstrumentType(uppcl)).toBe('Corporate Bonds / NCDs');
    expect(classifyCreditQualityTier(unratedStateCorp)).toBe('AA & Below / Unrated');
    expect(classifyDebtInstrumentType(unratedStateCorp)).toBe('Corporate Bonds / NCDs');

    const summary = computeDebtXRayBreakdown(
      [{ holding: makeHolding({ schemeCode: 128006, marketValue: 100000 }), doc: makeDoc(128006, 'Medium Term', [uppcl]) }],
      100000,
    );
    expect(summary.sovereignWeightPctOfDebt).toBe(0);
    expect(summary.highGradePctOfDebt).toBe(0);
    expect(summary.belowAaPlusPctOfDebt).toBe(100);
  });

  it('classifies INF G-Sec/SDL ETFs as Sovereign and Debt FoF/CDMDF units into CDMDF / Debt FoF Units (Challenge 4)', () => {
    const gsecEtf = makeStock({
      isin: 'INF109KC18O0',
      instrumentName: 'ICICI Prudential Nifty 10 Year Benchmark G-Sec ETF',
      sector: 'Capital Markets',
      marketCap: 'Debt / Sovereign',
      weightPct: 20,
    });
    const utiGsecEtf = makeStock({
      isin: 'INF789F1AZE6',
      instrumentName: 'MF UNITS Nifty 5 yr Benchmark G-Sec ETF ETF',
      sector: '-',
      marketCap: 'Debt / Sovereign',
      weightPct: 10,
    });
    const sdlIndex = makeStock({
      isin: 'INF174KA1IR9',
      instrumentName: 'Kotak Nifty SDL Apr 2032 Top 12 Equal Weight Index Fund - Direct Growth',
      sector: 'Mutual Fund',
      marketCap: 'Debt / Sovereign',
      weightPct: 10,
    });
    const corpBondFof = makeStock({
      isin: 'INF789F1A538',
      instrumentName: 'MF UNITS UTI - CORPORATE BOND FUND',
      sector: '-',
      marketCap: 'Debt / Sovereign',
      weightPct: 50,
    });
    const psuPlusSdl = makeStock({
      isin: 'INF109KC1S88',
      instrumentName: 'ICICI Pru Nifty PSU Bond Plus SDL Sep 2027 40:60 Index Fund-Direct-Growth',
      sector: 'Capital Markets',
      marketCap: 'Debt / Sovereign',
      weightPct: 10,
    });

    for (const sov of [gsecEtf, utiGsecEtf, sdlIndex]) {
      expect(classifyCreditQualityTier(sov)).toBe('Sovereign');
      expect(classifyDebtInstrumentType(sov)).toBe('Sovereign / G-Sec / SDL / T-Bill');
    }
    for (const fof of [corpBondFof, psuPlusSdl]) {
      expect(classifyCreditQualityTier(fof)).toBe('CDMDF / Debt FoF Units');
      expect(classifyDebtInstrumentType(fof)).toBe('CDMDF / Debt FoF');
    }

    const summary = computeDebtXRayBreakdown(
      [
        {
          holding: makeHolding({ schemeCode: 153442, marketValue: 100000 }),
          doc: makeDoc(153442, 'Debt FoF', [gsecEtf, utiGsecEtf, sdlIndex, corpBondFof, psuPlusSdl]),
        },
      ],
      100000,
    );
    expect(summary.sovereignWeightPctOfDebt).toBeCloseTo(40, 2);
    expect(summary.highGradePctOfDebt).toBeCloseTo(40, 2);
    expect(summary.belowAaPlusPctOfDebt).toBe(0);
    expect(summary.creditQualitySplit.find((c) => c.tier === 'CDMDF / Debt FoF Units')?.weightPctOfDebt).toBeCloseTo(60, 2);
  });
});
