import { describe, expect, it } from 'vitest';
import {
  classifySchemeName,
  parseAmfiNavAllToCategories,
} from '@/lib/mf/amfiParser';
import {
  buildAmfiNavAll6ColFixture,
  buildAmfiNavAll8ColFixture,
} from '../e2e/fixtures/amfi';

describe('classifySchemeName', () => {
  it('classifies Direct/Regular and Growth/IDCW accurately', () => {
    expect(classifySchemeName('Parag Parikh Flexi Cap Fund - Direct Plan - Growth')).toEqual({
      planType: 'Direct',
      optionType: 'Growth',
    });
    expect(classifySchemeName('HDFC Mid-Cap Opportunities - Regular Plan - IDCW Payout')).toEqual({
      planType: 'Regular',
      optionType: 'IDCW',
    });
    expect(classifySchemeName('Bharat Bond FOF April 2030')).toEqual({
      planType: 'Unknown',
      optionType: 'Other',
    });
    expect(
      classifySchemeName('Nippon India Growth Mid Cap Fund - Direct Plan - IDCW Option'),
    ).toEqual({
      planType: 'Direct',
      optionType: 'IDCW',
    });
    expect(
      classifySchemeName('Aditya Birla Sun Life Dividend Yield Fund - Direct Plan - GROWTH'),
    ).toEqual({
      planType: 'Direct',
      optionType: 'Growth',
    });
    expect(
      classifySchemeName('Nippon India Growth Mid Cap Fund - Regular Plan - Bonus Option'),
    ).toEqual({
      planType: 'Regular',
      optionType: 'Other',
    });
    expect(
      classifySchemeName('Nippon India Large Cap Fund-Institutional Plan Growth Plan Bonus Option'),
    ).toEqual({
      planType: 'Unknown',
      optionType: 'Other',
    });
    expect(
      classifySchemeName('Edelweiss BSE LargeMid (60:40) Stable dividend 50 ETF'),
    ).toEqual({
      planType: 'Unknown',
      optionType: 'Other',
    });
  });
});

describe('parseAmfiNavAllToCategories', () => {
  it('parses live 8-column AMFI NAVAll.txt (Plan;Option;Net Asset Value;Date) accurately', () => {
    const liveSample = [
      'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Plan;Option;Net Asset Value;Date',
      '',
      'Open Ended Schemes(Debt Scheme - Banking and PSU Fund)',
      '',
      'Franklin Templeton Mutual Fund',
      '',
      '129008;INF090I01KR8;-;Franklin India Banking & PSU Debt Fund;Direct Plan;Growth;25.4416;27-Nov-2026',
      '129009;INF090I01KS6;INF090I01KT4;Franklin India Banking & PSU Debt Fund;Direct Plan;IDCW;11.5126;27-Nov-2026',
      '148304;INF090I01VZ8;-;Franklin India Credit Risk Fund (No. of segregated portfolios-3);Direct Plan;Growth;0.0000;27-Nov-2026',
      '',
      'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
      'PPFAS Mutual Fund',
      '122639;INF879O01027;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;96.5013;26-Nov-2026',
      '122640;INF879O01019;-;Parag Parikh Flexi Cap Fund;Regular Plan;Growth;88.4200;26-Nov-2026',
      '',
      'Open Ended Schemes(Equity Scheme - Mid Cap Fund)',
      'Nippon India Mutual Fund',
      '118666;INF204K01E39;INF204K01E47;Nippon India Growth Mid Cap Fund;Direct Plan;IDCW Option;191.3623;27-Nov-2026',
      '',
      'Open Ended Schemes(Equity Scheme - Dividend Yield Fund)',
      'Aditya Birla Sun Life Mutual Fund',
      '119507;INF209K01WA1;-;Aditya Birla Sun Life Dividend Yield Fund;Direct Plan;GROWTH;499.32;26-Nov-2026',
      '',
      'Interval Fund Schemes(Income)',
      'Kotak Mahindra Mutual Fund',
      '146839;-;INF174KA1DD0;Kotak Monthly Interval Plan Series 4;;;10.0087785;17-Apr-2019',
      '154679;INF955L01JF3;-;Baroda BNP Paribas Short Term Fund;;Direct Weekly Reinvestment;14.5500;27-Nov-2026',
      '150181;INF251K01HD8;INF251K01HE6;Baroda BNP Paribas Dynamic Term Fund;Direct Plan;Direct Plan - Half Yearly IDCW Option;10.0000;28-Jun-2024',
      '149669;INF173K01FQ0;-;Sundaram Multi Cap Fund (Formerly Known as Principal Multi Cap Growth Fund);Direct Plan;GROWTH;442.7863;27-Nov-2026',
      '154940;INF247L01FI2;-;Motilal Oswal Nifty500 Growth 50 ETF;Direct Plan;GROWTH;102.5000;27-Nov-2026',
      '138330;INF223J01OO2;-;PGIM India Corporate Bond Fund;Direct Plan;Direct Growth;51.318;27-Nov-2026',
      '119758;INF174K01KF1;-;Kotak Gilt Fund;Direct Plan;Payout of Income Distribution cum capital withdrawal option - Direct;24.6077;27-Nov-2026',
      '154535;INF754K01XX1;-;Edelweiss BSE LargeMid (60:40) Stable dividend 50 ETF;;;42.1000;27-Nov-2026',
      '130003;INF109K01XX9;-;ICICI Prudential Growth Fund - Series 1;;;15.4000;27-Nov-2026',
      '199998;INF000000001;-;Suspended Live Scheme;Direct Plan;Growth;N.A.;27-Nov-2026',
    ].join('\n');

    const parsed = parseAmfiNavAllToCategories(liveSample);
    expect(parsed.totalSchemes).toBe(15);
    expect(parsed.categories).toEqual([
      'Debt Scheme - Banking and PSU Fund',
      'Equity Scheme - Dividend Yield Fund',
      'Equity Scheme - Flexi Cap Fund',
      'Equity Scheme - Mid Cap Fund',
      'Income',
    ]);

    const all = Object.values(parsed.schemesByCategory).flat();
    expect(all.some((s) => s.schemeCode === 148304)).toBe(false);
    expect(all.some((s) => s.schemeCode === 199998)).toBe(false);

    const dupPlanRow = all.find((s) => s.schemeCode === 150181);
    expect(dupPlanRow?.schemeName).toBe(
      'Baroda BNP Paribas Dynamic Term Fund - Direct Plan - Half Yearly IDCW Option',
    );
    expect(dupPlanRow?.planType).toBe('Direct');
    expect(dupPlanRow?.optionType).toBe('IDCW');

    const growthInBaseName = all.find((s) => s.schemeCode === 149669);
    expect(growthInBaseName?.schemeName).toBe(
      'Sundaram Multi Cap Fund (Formerly Known as Principal Multi Cap Growth Fund) - Direct Plan - GROWTH',
    );
    expect(growthInBaseName?.planType).toBe('Direct');
    expect(growthInBaseName?.optionType).toBe('Growth');

    const growthEtf = all.find((s) => s.schemeCode === 154940);
    expect(growthEtf?.schemeName).toBe(
      'Motilal Oswal Nifty500 Growth 50 ETF - Direct Plan - GROWTH',
    );
    expect(growthEtf?.optionType).toBe('Growth');

    const pgimDedup = all.find((s) => s.schemeCode === 138330);
    expect(pgimDedup?.schemeName).toBe(
      'PGIM India Corporate Bond Fund - Direct Plan - Growth',
    );
    expect(pgimDedup?.planType).toBe('Direct');
    expect(pgimDedup?.optionType).toBe('Growth');

    const kotakDedup = all.find((s) => s.schemeCode === 119758);
    expect(kotakDedup?.schemeName).toBe(
      'Kotak Gilt Fund - Direct Plan - Payout of Income Distribution cum capital withdrawal option',
    );
    expect(kotakDedup?.planType).toBe('Direct');
    expect(kotakDedup?.optionType).toBe('IDCW');

    const divEtf = all.find((s) => s.schemeCode === 154535);
    expect(divEtf?.planType).toBe('Unknown');
    expect(divEtf?.optionType).toBe('Other');

    const growthSeries = all.find((s) => s.schemeCode === 130003);
    expect(growthSeries?.planType).toBe('Unknown');
    expect(growthSeries?.optionType).toBe('Other');

    const filteredFlexiDirect = parseAmfiNavAllToCategories(liveSample, {
      categoryFilter: 'Equity Scheme - Flexi Cap Fund',
      planFilter: 'direct',
    });
    expect(filteredFlexiDirect.totalSchemes).toBe(1);
    expect(
      filteredFlexiDirect.schemesByCategory['Equity Scheme - Flexi Cap Fund']?.[0]?.schemeCode,
    ).toBe(122639);

    expect(parseAmfiNavAllToCategories('').totalSchemes).toBe(0);

    const franklinDirect = all.find((s) => s.schemeCode === 129008);
    expect(franklinDirect).toMatchObject({
      schemeCode: 129008,
      isinGrowth: 'INF090I01KR8',
      schemeName: 'Franklin India Banking & PSU Debt Fund - Direct Plan - Growth',
      amcName: 'Franklin Templeton Mutual Fund',
      category: 'Debt Scheme - Banking and PSU Fund',
      nav: 25.4416,
      navDate: '27-Nov-2026',
      planType: 'Direct',
      optionType: 'Growth',
    });

    const nipponGrowthIdcw = all.find((s) => s.schemeCode === 118666);
    expect(nipponGrowthIdcw?.planType).toBe('Direct');
    expect(nipponGrowthIdcw?.optionType).toBe('IDCW');

    const abslDivYieldGrowth = all.find((s) => s.schemeCode === 119507);
    expect(abslDivYieldGrowth?.planType).toBe('Direct');
    expect(abslDivYieldGrowth?.optionType).toBe('Growth');

    const intervalNoPlan = all.find((s) => s.schemeCode === 146839);
    expect(intervalNoPlan?.amcName).toBe('Kotak Mahindra Mutual Fund');
    expect(intervalNoPlan?.schemeName).toBe('Kotak Monthly Interval Plan Series 4');
    expect(intervalNoPlan?.planType).toBe('Unknown');
    expect(intervalNoPlan?.optionType).toBe('Other');

    const optionOnlyPlan = all.find((s) => s.schemeCode === 154679);
    expect(optionOnlyPlan?.planType).toBe('Direct');
    expect(optionOnlyPlan?.optionType).toBe('IDCW');

    // Also verifies headless live 8-column rows infer NAV column cleanly
    const headless = [
      'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
      'PPFAS Mutual Fund',
      '122639;INF879O01027;-;Parag Parikh Flexi Cap Fund;Direct Plan;Growth;96.5013;26-Nov-2026',
    ].join('\n');
    const headlessParsed = parseAmfiNavAllToCategories(headless);
    expect(headlessParsed.totalSchemes).toBe(1);
    expect(headlessParsed.schemesByCategory['Equity Scheme - Flexi Cap Fund'][0]?.nav).toBe(
      96.5013,
    );
  });

  it('parses legacy 8-column AMFI NAVAll.txt across 56 AMCs and skips N.A. NAVs', () => {
    const parsed = parseAmfiNavAllToCategories(buildAmfiNavAll8ColFixture());
    const allSchemes = Object.values(parsed.schemesByCategory).flat();
    const amcSet = new Set(allSchemes.map((s) => s.amcName));
    expect(amcSet.size).toBe(56);
    expect(allSchemes.some((s) => s.schemeCode === 199999)).toBe(false);
    expect(parsed.totalSchemes).toBe(56 * 3);
    expect(parsed.categories.length).toBeGreaterThan(0);
  });

  it('parses 6-column legacy AMFI NAVAll.txt and supports category/plan filters', () => {
    const raw6 = buildAmfiNavAll6ColFixture();
    const all6 = parseAmfiNavAllToCategories(raw6);
    expect(all6.totalSchemes).toBe(24);

    const directOnly = parseAmfiNavAllToCategories(raw6, { planFilter: 'direct' });
    expect(directOnly.totalSchemes).toBe(12);
    expect(
      Object.values(directOnly.schemesByCategory)
        .flat()
        .every((s) => s.planType === 'Direct'),
    ).toBe(true);
  });
});
