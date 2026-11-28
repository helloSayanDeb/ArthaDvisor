import type {
  MfNavSeriesResponse,
  MfSchemeMeta,
  MfSchemeSummary,
  NavPoint,
} from '~types/mf';

function formatIsoToRawDdMmYyyy(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

function generateTradingDates(startIso: string, count: number): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startIso}T00:00:00Z`);
  while (dates.length < count) {
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.push(cursor.toISOString().slice(0, 10));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function buildSyntheticNavSeries(options: {
  startIso: string;
  count: number;
  startNav: number;
  annualDrift: number;
  volatility: number;
  phaseOffset: number;
  flat?: boolean;
}): NavPoint[] {
  const dates = generateTradingDates(options.startIso, options.count);
  const dailyDrift = options.annualDrift / 252;
  let nav = options.startNav;

  return dates.map((date, idx) => {
    if (options.flat) {
      return {
        date,
        rawDate: formatIsoToRawDdMmYyyy(date),
        nav: Number(options.startNav.toFixed(4)),
      };
    }

    const wave =
      Math.sin((idx + options.phaseOffset) * 0.17) * 0.65 +
      Math.cos((idx + options.phaseOffset) * 0.043) * 0.35;
    const shock = idx > 0 ? dailyDrift + wave * options.volatility : 0;
    nav = Math.max(1.0, nav * (1 + shock));

    return {
      date,
      rawDate: formatIsoToRawDdMmYyyy(date),
      nav: Number(nav.toFixed(4)),
    };
  });
}

const FIXED_FETCHED_AT = '2026-11-27T18:35:00.000Z';

export const MFAPI_VALID_122639: MfNavSeriesResponse = {
  meta: {
    fund_house: 'PPFAS Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Equity Scheme - Flexi Cap Fund',
    scheme_code: 122639,
    scheme_name: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    isin_growth: 'INF879O01027',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2021-06-01',
    count: 1350,
    startNav: 44.2,
    annualDrift: 0.165,
    volatility: 0.0085,
    phaseOffset: 3,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_BENCHMARK_120716: MfNavSeriesResponse = {
  meta: {
    fund_house: 'UTI Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Other Scheme - Index Funds',
    scheme_code: 120716,
    scheme_name: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
    isin_growth: 'INF789F01XA0',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2021-06-01',
    count: 1350,
    startNav: 102.5,
    annualDrift: 0.132,
    volatility: 0.0095,
    phaseOffset: 1,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_PEER_118989: MfNavSeriesResponse = {
  meta: {
    fund_house: 'HDFC Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Equity Scheme - Flexi Cap Fund',
    scheme_code: 118989,
    scheme_name: 'HDFC Flexi Cap Fund - Direct Plan - Growth',
    isin_growth: 'INF179K01BB8',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2021-06-01',
    count: 1350,
    startNav: 920.4,
    annualDrift: 0.155,
    volatility: 0.0092,
    phaseOffset: 7,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_YOUNG_SCHEME: MfNavSeriesResponse = {
  meta: {
    fund_house: 'Helios Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Equity Scheme - Flexi Cap Fund',
    scheme_code: 152101,
    scheme_name: 'Helios Flexi Cap Fund - Direct Plan - Growth',
    isin_growth: 'INF0R8701012',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2025-02-03',
    count: 420,
    startNav: 10.0,
    annualDrift: 0.14,
    volatility: 0.009,
    phaseOffset: 11,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_SHORT_OVERLAP: MfNavSeriesResponse = {
  meta: {
    fund_house: 'Zerodha Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Equity Scheme - ELSS',
    scheme_code: 152555,
    scheme_name: 'Zerodha ELSS Tax Saver Nifty LargeMidcap 250 Index Fund - Direct - Growth',
    isin_growth: 'INF0R8F01020',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2026-11-16',
    count: 8,
    startNav: 12.15,
    annualDrift: 0.12,
    volatility: 0.006,
    phaseOffset: 2,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_FLAT_NAV: MfNavSeriesResponse = {
  meta: {
    fund_house: 'Quantum Mutual Fund',
    scheme_type: 'Open Ended Schemes',
    scheme_category: 'Debt Scheme - Liquid Fund',
    scheme_code: 159001,
    scheme_name: 'Flat Test Liquid Fund - Direct Plan - Growth',
    isin_growth: 'INF082J01012',
    isin_div_reinvestment: null,
  },
  navSeries: buildSyntheticNavSeries({
    startIso: '2024-01-01',
    count: 300,
    startNav: 10.0,
    annualDrift: 0,
    volatility: 0,
    phaseOffset: 0,
    flat: true,
  }),
  fetchedAt: FIXED_FETCHED_AT,
  stale: false,
};

export const MFAPI_SEARCH_PARAG: MfSchemeSummary[] = [
  {
    schemeCode: 122639,
    schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'PPFAS Mutual Fund',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF879O01027',
    latestNav: MFAPI_VALID_122639.navSeries[MFAPI_VALID_122639.navSeries.length - 1]?.nav,
    latestDate: MFAPI_VALID_122639.navSeries[MFAPI_VALID_122639.navSeries.length - 1]?.date,
  },
  {
    schemeCode: 122640,
    schemeName: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth',
    planType: 'Regular',
    optionType: 'Growth',
    amcName: 'PPFAS Mutual Fund',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: 'INF879O01019',
    latestNav: 78.42,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 147481,
    schemeName: 'Parag Parikh Tax Saver Fund - Direct Plan - Growth',
    planType: 'Direct',
    optionType: 'Growth',
    amcName: 'PPFAS Mutual Fund',
    category: 'Equity Scheme - ELSS',
    isinGrowth: 'INF879O01100',
    latestNav: 32.15,
    latestDate: '2026-11-26',
  },
  {
    schemeCode: 122641,
    schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - IDCW',
    planType: 'Direct',
    optionType: 'IDCW',
    amcName: 'PPFAS Mutual Fund',
    category: 'Equity Scheme - Flexi Cap Fund',
    isinGrowth: null,
    latestNav: 42.18,
    latestDate: '2026-11-26',
  },
];

export const MFAPI_INVALID_999999999_UPSTREAM = {
  meta: {
    scheme_code: 0,
  },
  data: [] as Array<{ date: string; nav: string }>,
  status: 'SUCCESS',
} as const;

export interface MfapiRawUpstreamPayload {
  meta: MfSchemeMeta;
  data: Array<{ date: string; nav: string }>;
  status: 'SUCCESS';
}

export function toMfapiRawPayload(series: MfNavSeriesResponse): MfapiRawUpstreamPayload {
  return {
    meta: series.meta,
    data: [...series.navSeries]
      .reverse()
      .map((point) => ({ date: point.rawDate, nav: point.nav.toFixed(4) })),
    status: 'SUCCESS',
  };
}
