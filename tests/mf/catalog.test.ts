import { describe, expect, it } from 'vitest';
import { AMC_AND_SIF_DIRECTORY } from '@/lib/mf/amcDirectory';
import {
  searchUnifiedCatalog,
  sifCodeToNumeric,
  type IndexedSchemeRecord,
  type UnifiedCatalogSnapshot,
} from '@/lib/mf/catalog';

describe('unified MF+SIF catalog search & directory', () => {
  it('covers all 75+ listed MF & SIF Asset Management Companies', () => {
    const names = AMC_AND_SIF_DIRECTORY.map((a) => a.legalName);
    expect(AMC_AND_SIF_DIRECTORY.length).toBeGreaterThanOrEqual(75);
    expect(names).toContain('SBI Funds Management Limited');
    expect(names).toContain('Zerodha CASE Asset Management Private Limited');
    expect(names).toContain('Jio BlackRock Asset Management Pvt. Ltd.');
    expect(names).toContain('Quant Money Managers Limited - SIF');
    expect(names).toContain('AlphaGrep Investment Management Pvt. Ltd.');
  });

  it('finds compound-spaced names (Jio -> JioBlackRock), hyphenated names, aliases, and SIF codes', () => {
    const mockSchemes: IndexedSchemeRecord[] = [
      {
        schemeCode: 153859,
        schemeName: 'JioBlackRock Flexi Cap Fund - Direct Plan - Growth Option',
        planType: 'Direct',
        optionType: 'Growth',
        amcName: 'Jio BlackRock Mutual Fund',
        legalAmcName: 'Jio BlackRock Asset Management Pvt. Ltd.',
        category: 'Equity Scheme - Flexi Cap Fund',
        active: true,
        segment: 'MF',
        sifCode: null,
        searchBlob: '153859 jioblackrock flexi cap fund direct plan growth option jio blackrock',
        compactBlob: '153859jioblackrockflexicapfunddirectplangrowthoption',
      },
      {
        schemeCode: sifCodeToNumeric('SIF-120'),
        schemeName: 'Altiva Equity Ex-Top 100 Long-Short Fund - Direct Plan - Growth',
        planType: 'Direct',
        optionType: 'Growth',
        amcName: 'Altiva SIF',
        legalAmcName: 'Edelweiss Asset Management Limited - SIF',
        category: 'Equity Oriented Investment Strategies',
        active: true,
        segment: 'SIF',
        sifCode: 'SIF-120',
        searchBlob: '9000120 sif 120 altiva equity ex top 100 long short fund edelweiss sif',
        compactBlob: '9000120sif120altivaequityextop100longshortfund',
      },
      {
        schemeCode: 122639,
        schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
        planType: 'Direct',
        optionType: 'Growth',
        amcName: 'PPFAS Mutual Fund',
        legalAmcName: 'PPFAS Asset Management Pvt. Ltd.',
        category: 'Equity Scheme - Flexi Cap Fund',
        active: true,
        segment: 'MF',
        sifCode: null,
        searchBlob: '122639 parag parikh flexi cap fund direct plan growth ppfas asset management',
        compactBlob: '122639paragparikhflexicapfunddirectplangrowthppfas',
      },
    ];

    const snapshot: UnifiedCatalogSnapshot = {
      schemes: mockSchemes,
      byCode: new Map(mockSchemes.map((s) => [s.schemeCode, s])),
      bySifCode: new Map([['SIF-120', mockSchemes[1]]]),
      amcs: [],
      categories: [],
      stats: {
        totalCatalogSchemes: 3,
        activeMfSchemes: 2,
        activeSifSchemes: 1,
        uniqueActiveFunds: 3,
        directGrowthCount: 3,
        amcCount: AMC_AND_SIF_DIRECTORY.length,
      },
      fetchedAt: new Date().toISOString(),
    };

    expect(searchUnifiedCatalog(snapshot, { q: 'jio' }).length).toBe(1);
    expect(searchUnifiedCatalog(snapshot, { q: 'ppfas flexicap' }).length).toBe(1);
    expect(searchUnifiedCatalog(snapshot, { q: 'altiva' })[0]?.sifCode).toBe('SIF-120');
    expect(searchUnifiedCatalog(snapshot, { q: 'SIF-120' })[0]?.schemeCode).toBe(9000120);
  });
});
