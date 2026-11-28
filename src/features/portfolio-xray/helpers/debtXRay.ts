import type { FundHoldingsDocument, StockHolding } from '@/types/holdings';
import type { PortfolioHoldingItem } from '@/types/portfolio';

export type CreditQualityTier =
  | 'Sovereign'
  | 'AAA'
  | 'AA+'
  | 'AA & Below / Unrated'
  | 'A1+ / Short-Term'
  | 'Cash / TREPS / Reverse Repo'
  | 'CDMDF / Debt FoF Units';

export type DebtInstrumentType =
  | 'Sovereign / G-Sec / SDL / T-Bill'
  | 'Corporate Bonds / NCDs'
  | 'Commercial Paper (CP)'
  | 'Certificate of Deposit (CD)'
  | 'TREPS / Reverse Repo / Cash'
  | 'CDMDF / Debt FoF';

export interface DebtTierSplit {
  tier: CreditQualityTier;
  weightPctOfPortfolio: number;
  weightPctOfDebt: number;
  valueInr: number;
  instrumentCount: number;
}

export interface DebtInstrumentSplit {
  instrumentType: DebtInstrumentType;
  weightPctOfPortfolio: number;
  weightPctOfDebt: number;
  valueInr: number;
  instrumentCount: number;
}

export interface DebtInstrumentExposure {
  isin: string;
  instrumentName: string;
  rawRating: string;
  creditTier: CreditQualityTier;
  instrumentType: DebtInstrumentType;
  portfolioWeightPct: number;
  debtWeightPct: number;
  exposureInr: number;
  fundCount: number;
}

export interface DebtXRaySummary {
  debtSleeveValue: number;
  debtSleevePctOfPortfolio: number;
  mappedDebtFundCount: number;
  highGradePctOfDebt: number;
  aaPlusPctOfDebt: number;
  belowAaPlusPctOfDebt: number;
  cpWeightPctOfDebt: number;
  cdWeightPctOfDebt: number;
  trepsCashWeightPctOfDebt: number;
  sovereignWeightPctOfDebt: number;
  creditQualitySplit: DebtTierSplit[];
  instrumentSplit: DebtInstrumentSplit[];
  topDebtHoldings: DebtInstrumentExposure[];
}

const CANONICAL_TIER_ORDER: ReadonlyArray<CreditQualityTier> = [
  'Sovereign',
  'AAA',
  'AA+',
  'AA & Below / Unrated',
  'A1+ / Short-Term',
  'Cash / TREPS / Reverse Repo',
  'CDMDF / Debt FoF Units',
];

const CASH_TREPS_RE =
  /\b(treps|tri-?party\s*repo|cblo|reverse\s*repo|corporate\s+bond\s+repo|repo\s+on|clearing\s*corp\w*|ccil|net\s+current\s+assets|net\s+receivables?|net\s+payables?|cash\s*&\s*cash|cash\s*&\s*equivalents?|cash\s+and\s+equivalents?|cash\s+margin|margin\s+money)\b/i;

const DEBT_RATING_SECTOR_RE =
  /(?:\b(?:CRISIL|ICRA|CARE|IND|FITCH|BRICKWORK|ACUITE)\s*(?:\]|\s*[-–])?\s*(?:AAA|AA[+-]?|A1\s*\+|A[+-]?|BBB[+-]?|BB[+-]?|B[+-]?|[CD])(?:\s*\((?:SO|CE)\))?(?=$|[\s,(])|\b(?:SOV|SOVEREIGN)\b|\b(?:AAA|AA-|AA|BBB[+-]?|BB[+-]?|UNRATED|CDMDF)\b|(?:^|[^A-Z0-9])(?:AA\+|A1\s*\+|P1\s*\+|F1\s*\+)(?=$|[^A-Z0-9])|^A[+-]$)/i;

const GENUINE_DEBT_NAME_RE =
  /\b(g-?sec|treasury\s*bill|t-?bill|tbill|sovereign|sdl|state\s+development\s+loan|state\s+government|government\s+of\s+india|debenture|ncd|bond|commercial\s+paper|certificate\s+of\s+deposit|cdmdf|pass\s+through\s+certificate|floating\s+rate|zero\s+coupon|treps|reverse\s*repo)\b/i;

const SOVEREIGN_NAME_RE =
  /\b(?:G-?SEC|TREASURY\s*BILL|T-?BILL|TBILL|GOVERNMENT\s+OF\s+INDIA|STATE\s+GOVERNMENT|SDL)\b/i;

const SOVEREIGN_INF_ETF_RE =
  /\b(?:G-?SEC|GILT|T-?BILL|TREASURY\s*BILL|SDL|STATE\s+DEVELOPMENT\s+LOAN)\b/i;

const MIXED_OR_CORP_BOND_INF_RE =
  /\b(?:PSU|CORPORATE|NBFC|AAA|CREDIT|BOND\s+PLUS|FLOATING\s+RATE|SHORT\s+TERM)\b/i;

function isSovereignInfEtf(isin: string, name: string): boolean {
  return (
    isin.startsWith('INF') &&
    SOVEREIGN_INF_ETF_RE.test(name) &&
    !MIXED_OR_CORP_BOND_INF_RE.test(name)
  );
}

function isCdmdfOrDebtFofHolding(isin: string, name: string, sector: string): boolean {
  return (
    isin.startsWith('INF') ||
    /\bCDMDF\b|CORPORATE\s+DEBT\s+MARKET\s+DEVELOPMENT\s+FUND/i.test(`${name} ${sector}`)
  );
}

function isGenuineSovereignHolding(isin: string, name: string, sector: string): boolean {
  if (/^IN\d{2}/.test(isin)) return true;
  if (isSovereignInfEtf(isin, name)) return true;
  if (isin.startsWith('INF')) return false;

  const hasExplicitSovSector = /\b(?:SOV|SOVEREIGN)\b/i.test(sector);
  if (hasExplicitSovSector) return true;

  const isCorporateIsin = /^IN[E89]/i.test(isin);
  const hasCorporateRating = DEBT_RATING_SECTOR_RE.test(sector);
  return !isCorporateIsin && !hasCorporateRating && SOVEREIGN_NAME_RE.test(name);
}

function isCashOrTrepsHolding(stock: StockHolding, isin: string, name: string, sector: string): boolean {
  if (isEquityFalsePositive(stock)) return false;
  return (
    stock.marketCap === 'Cash / TREPS' ||
    isin.startsWith('TREPS') ||
    CASH_TREPS_RE.test(`${name} ${sector}`)
  );
}

/**
 * Guards against equity rows falsely tagged 'Debt / Sovereign' or 'Cash / TREPS' in ingested seed files
 * (e.g. PTC Industries INE596F01018, Radiant Cash INE855R01021, Spectrum Electrical IN801EO01011, US equities).
 */
export function isEquityFalsePositive(stock: StockHolding): boolean {
  if (stock.marketCap !== 'Debt / Sovereign' && stock.marketCap !== 'Cash / TREPS') {
    return false;
  }
  const isin = (stock.isin || '').trim().toUpperCase();
  if (/^(?:TREP|TREPS|GSECREPO|INCBLO|INTREP|CBLO|REPO|CASH)/i.test(isin)) {
    return false;
  }

  const isIndianEquityIsin = /^IN[E8][A-Z0-9]{4}01\d{3}$/.test(isin);
  const isForeignEquityIsin = /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin) && !isin.startsWith('IN');
  if (!isIndianEquityIsin && !isForeignEquityIsin) return false;

  const sector = (stock.sector || '').trim();
  const name = (stock.instrumentName || '').trim();

  if (CASH_TREPS_RE.test(`${name} ${sector}`)) return false;
  if (DEBT_RATING_SECTOR_RE.test(sector)) return false;
  if (GENUINE_DEBT_NAME_RE.test(name)) return false;

  return true;
}

export function isGenuineDebtOrCashHolding(stock: StockHolding): boolean {
  return (
    (stock.marketCap === 'Cash / TREPS' || stock.marketCap === 'Debt / Sovereign') &&
    !isEquityFalsePositive(stock)
  );
}

export function classifyCreditQualityTier(stock: StockHolding): CreditQualityTier {
  const isin = (stock.isin || '').trim().toUpperCase();
  const name = (stock.instrumentName || '').trim();
  const sector = (stock.sector || '').trim();

  if (isCashOrTrepsHolding(stock, isin, name, sector)) {
    return 'Cash / TREPS / Reverse Repo';
  }

  if (isGenuineSovereignHolding(isin, name, sector)) {
    return 'Sovereign';
  }

  if (isCdmdfOrDebtFofHolding(isin, name, sector)) {
    return 'CDMDF / Debt FoF Units';
  }

  if (
    /(?:^|[^A-Z0-9])(?:A1\s*\+|P1\s*\+|F1\s*\+)(?=$|[^A-Z0-9])/i.test(sector) ||
    /^INE[A-Z0-9]{4}(?:14|16|D4|D6)[A-Z0-9]{3}$/.test(isin)
  ) {
    return 'A1+ / Short-Term';
  }

  if (/\bAAA\b/i.test(sector)) {
    return 'AAA';
  }

  if (/(?:^|[^A-Z0-9])AA\+(?=$|[^A-Z0-9])/i.test(sector)) {
    return 'AA+';
  }

  return 'AA & Below / Unrated';
}

export function classifyDebtInstrumentType(stock: StockHolding): DebtInstrumentType {
  const isin = (stock.isin || '').trim().toUpperCase();
  const name = (stock.instrumentName || '').trim();
  const sector = (stock.sector || '').trim();

  if (isCashOrTrepsHolding(stock, isin, name, sector)) {
    return 'TREPS / Reverse Repo / Cash';
  }

  if (/^INE[A-Z0-9]{4}(?:14|D4)[A-Z0-9]{3}$/.test(isin)) {
    return 'Commercial Paper (CP)';
  }

  if (/^INE[A-Z0-9]{4}(?:16|D6)[A-Z0-9]{3}$/.test(isin)) {
    return 'Certificate of Deposit (CD)';
  }

  if (isGenuineSovereignHolding(isin, name, sector)) {
    return 'Sovereign / G-Sec / SDL / T-Bill';
  }

  if (isCdmdfOrDebtFofHolding(isin, name, sector)) {
    return 'CDMDF / Debt FoF';
  }

  if (/\b(?:CP|COMMERCIAL\s+PAPER)\b/i.test(name)) {
    return 'Commercial Paper (CP)';
  }

  if (/\b(?:CD|CERTIFICATE\s+OF\s+DEPOSIT)\b/i.test(name)) {
    return 'Certificate of Deposit (CD)';
  }

  return 'Corporate Bonds / NCDs';
}

export function computeDebtXRayBreakdown(
  matchedEntries: ReadonlyArray<{ holding: PortfolioHoldingItem; doc: FundHoldingsDocument }>,
  mappedPortfolioValue: number,
): DebtXRaySummary {
  const tierAgg = new Map<CreditQualityTier, { valueInr: number; keys: Set<string> }>();
  const instrumentAgg = new Map<DebtInstrumentType, { valueInr: number; keys: Set<string> }>();
  const holdingAgg = new Map<
    string,
    {
      isin: string;
      instrumentName: string;
      rawRating: string;
      creditTier: CreditQualityTier;
      instrumentType: DebtInstrumentType;
      exposureInr: number;
      funds: Set<number>;
    }
  >();
  const mappedDebtFunds = new Set<number>();

  let debtSleeveValue = 0;

  for (const { holding, doc } of matchedEntries) {
    if (holding.marketValue <= 0) continue;
    for (const stock of doc.holdings) {
      if (!isGenuineDebtOrCashHolding(stock)) continue;
      const valueInr = (holding.marketValue * stock.weightPct) / 100;
      if (valueInr <= 0) continue;

      debtSleeveValue += valueInr;
      mappedDebtFunds.add(doc.schemeCode);

      const creditTier = classifyCreditQualityTier(stock);
      const instrumentType = classifyDebtInstrumentType(stock);
      const cleanIsin = (stock.isin || '').trim().toUpperCase();
      const aggKey =
        cleanIsin && !cleanIsin.startsWith('TREPS')
          ? cleanIsin
          : `TREPS:${(stock.instrumentName || '').trim().toUpperCase()}`;

      const tierEntry = tierAgg.get(creditTier);
      if (tierEntry) {
        tierEntry.valueInr += valueInr;
        tierEntry.keys.add(aggKey);
      } else {
        tierAgg.set(creditTier, { valueInr, keys: new Set([aggKey]) });
      }

      const instEntry = instrumentAgg.get(instrumentType);
      if (instEntry) {
        instEntry.valueInr += valueInr;
        instEntry.keys.add(aggKey);
      } else {
        instrumentAgg.set(instrumentType, { valueInr, keys: new Set([aggKey]) });
      }

      const existingHolding = holdingAgg.get(aggKey);
      const rawRating = (stock.sector || '').trim() || creditTier;
      if (existingHolding) {
        existingHolding.exposureInr += valueInr;
        existingHolding.funds.add(doc.schemeCode);
        if (existingHolding.rawRating === 'Other' && rawRating !== 'Other') {
          existingHolding.rawRating = rawRating;
        }
      } else {
        holdingAgg.set(aggKey, {
          isin: cleanIsin || 'TREPS0000001',
          instrumentName: stock.instrumentName,
          rawRating,
          creditTier,
          instrumentType,
          exposureInr: valueInr,
          funds: new Set([doc.schemeCode]),
        });
      }
    }
  }

  const portfolioDenom = mappedPortfolioValue > 0 ? mappedPortfolioValue : 1;
  const debtDenom = debtSleeveValue > 0 ? debtSleeveValue : 1;

  const creditQualitySplit: DebtTierSplit[] = CANONICAL_TIER_ORDER.flatMap((tier) => {
    const entry = tierAgg.get(tier);
    if (!entry || entry.valueInr <= 0) return [];
    return [
      {
        tier,
        weightPctOfPortfolio: Number(((entry.valueInr / portfolioDenom) * 100).toFixed(2)),
        weightPctOfDebt: Number(((entry.valueInr / debtDenom) * 100).toFixed(2)),
        valueInr: Number(entry.valueInr.toFixed(2)),
        instrumentCount: entry.keys.size,
      },
    ];
  });

  const instrumentSplit: DebtInstrumentSplit[] = Array.from(instrumentAgg.entries())
    .map(([instrumentType, entry]) => ({
      instrumentType,
      weightPctOfPortfolio: Number(((entry.valueInr / portfolioDenom) * 100).toFixed(2)),
      weightPctOfDebt: Number(((entry.valueInr / debtDenom) * 100).toFixed(2)),
      valueInr: Number(entry.valueInr.toFixed(2)),
      instrumentCount: entry.keys.size,
    }))
    .sort((a, b) => b.valueInr - a.valueInr);

  const topDebtHoldings: DebtInstrumentExposure[] = Array.from(holdingAgg.values())
    .map((h) => ({
      isin: h.isin,
      instrumentName: h.instrumentName,
      rawRating: h.rawRating,
      creditTier: h.creditTier,
      instrumentType: h.instrumentType,
      portfolioWeightPct: Number(((h.exposureInr / portfolioDenom) * 100).toFixed(2)),
      debtWeightPct: Number(((h.exposureInr / debtDenom) * 100).toFixed(2)),
      exposureInr: Number(h.exposureInr.toFixed(2)),
      fundCount: h.funds.size,
    }))
    .sort((a, b) => b.exposureInr - a.exposureInr);

  const tierVal = (tier: CreditQualityTier) => tierAgg.get(tier)?.valueInr ?? 0;
  const instVal = (inst: DebtInstrumentType) => instrumentAgg.get(inst)?.valueInr ?? 0;

  const highGradeValue =
    tierVal('Sovereign') +
    tierVal('AAA') +
    tierVal('A1+ / Short-Term') +
    tierVal('Cash / TREPS / Reverse Repo');

  return {
    debtSleeveValue: Number(debtSleeveValue.toFixed(2)),
    debtSleevePctOfPortfolio:
      mappedPortfolioValue > 0
        ? Number(((debtSleeveValue / mappedPortfolioValue) * 100).toFixed(2))
        : 0,
    mappedDebtFundCount: mappedDebtFunds.size,
    highGradePctOfDebt:
      debtSleeveValue > 0 ? Number(((highGradeValue / debtDenom) * 100).toFixed(2)) : 0,
    aaPlusPctOfDebt:
      debtSleeveValue > 0 ? Number(((tierVal('AA+') / debtDenom) * 100).toFixed(2)) : 0,
    belowAaPlusPctOfDebt:
      debtSleeveValue > 0
        ? Number(((tierVal('AA & Below / Unrated') / debtDenom) * 100).toFixed(2))
        : 0,
    cpWeightPctOfDebt:
      debtSleeveValue > 0
        ? Number(((instVal('Commercial Paper (CP)') / debtDenom) * 100).toFixed(2))
        : 0,
    cdWeightPctOfDebt:
      debtSleeveValue > 0
        ? Number(((instVal('Certificate of Deposit (CD)') / debtDenom) * 100).toFixed(2))
        : 0,
    trepsCashWeightPctOfDebt:
      debtSleeveValue > 0
        ? Number(((instVal('TREPS / Reverse Repo / Cash') / debtDenom) * 100).toFixed(2))
        : 0,
    sovereignWeightPctOfDebt:
      debtSleeveValue > 0
        ? Number(((tierVal('Sovereign') / debtDenom) * 100).toFixed(2))
        : 0,
    creditQualitySplit,
    instrumentSplit,
    topDebtHoldings,
  };
}
