import type {
  FundHoldingsDocument,
  MarketCapTier,
  OverlapPairResult,
  OverlappingStockDetail,
} from '@/types/holdings';
import type { PortfolioHoldingItem } from '@/types/portfolio';
import {
  computeDebtXRayBreakdown,
  isEquityFalsePositive,
  type DebtXRaySummary,
} from './debtXRay';

export type { DebtXRaySummary };

export interface AggregateStockExposure {
  isin: string;
  instrumentName: string;
  sector: string;
  marketCap: MarketCapTier;
  portfolioWeightPct: number;
  exposureInr: number;
  fundCount: number;
}

export interface PortfolioXRayBreakdown {
  totalPortfolioValue: number;
  mappedValue: number;
  mappedCount: number;
  unmappedCount: number;
  latestDisclosureDate: string | null;
  oldestDisclosureDate: string | null;
  overlapPairs: OverlapPairResult[];
  topStocks: AggregateStockExposure[];
  marketCapSplit: Array<{ label: string; weightPct: number; valueInr: number }>;
  sectorSplit: Array<{ sector: string; weightPct: number; valueInr: number }>;
  debtXRay: DebtXRaySummary;
}

function isEquityStock(marketCap: MarketCapTier, isin: string): boolean {
  return (
    marketCap !== 'Cash / TREPS' &&
    marketCap !== 'Debt / Sovereign' &&
    !isin.startsWith('TREPS')
  );
}

export function computePairwiseStockOverlap(
  docs: FundHoldingsDocument[],
): OverlapPairResult[] {
  const pairs: OverlapPairResult[] = [];
  if (docs.length < 2) return pairs;

  for (let i = 0; i < docs.length; i++) {
    for (let j = i + 1; j < docs.length; j++) {
      const a = docs[i];
      const b = docs[j];

      const mapA = new Map<string, { name: string; sector: string; weight: number }>();
      for (const h of a.holdings) {
        if (!isEquityStock(h.marketCap, h.isin) && !isEquityFalsePositive(h)) continue;
        const prev = mapA.get(h.isin);
        mapA.set(h.isin, {
          name: h.instrumentName,
          sector: h.sector,
          weight: (prev?.weight ?? 0) + h.weightPct,
        });
      }

      const commonStocks: OverlappingStockDetail[] = [];
      let overlapPct = 0;

      const mapB = new Map<string, { name: string; sector: string; weight: number }>();
      for (const h of b.holdings) {
        if (!isEquityStock(h.marketCap, h.isin) && !isEquityFalsePositive(h)) continue;
        const prev = mapB.get(h.isin);
        mapB.set(h.isin, {
          name: h.instrumentName,
          sector: h.sector,
          weight: (prev?.weight ?? 0) + h.weightPct,
        });
      }

      for (const [isin, stockA] of mapA.entries()) {
        const stockB = mapB.get(isin);
        if (!stockB) continue;
        const minW = Math.min(stockA.weight, stockB.weight);
        if (minW <= 0) continue;
        overlapPct += minW;
        commonStocks.push({
          isin,
          instrumentName: stockA.name,
          sector: stockA.sector,
          weightA: Number(stockA.weight.toFixed(2)),
          weightB: Number(stockB.weight.toFixed(2)),
          overlapWeight: Number(minW.toFixed(2)),
        });
      }

      commonStocks.sort((x, y) => y.overlapWeight - x.overlapWeight);

      pairs.push({
        schemeCodeA: a.schemeCode,
        schemeNameA: a.schemeName,
        schemeCodeB: b.schemeCode,
        schemeNameB: b.schemeName,
        overlapPct: Number(overlapPct.toFixed(2)),
        commonStockCount: commonStocks.length,
        disclosureDateA: a.disclosureDate,
        disclosureDateB: b.disclosureDate,
        commonStocks,
      });
    }
  }

  return pairs.sort((a, b) => b.overlapPct - a.overlapPct);
}

export function matchHoldingToDisclosure(
  holding: PortfolioHoldingItem,
  docs: FundHoldingsDocument[],
): FundHoldingsDocument | null {
  if (holding.schemeCode) {
    const byCode = docs.find((d) => d.schemeCode === holding.schemeCode);
    if (byCode) return byCode;
  }
  if (holding.isin) {
    const byIsin = docs.find(
      (d) => d.isinGrowth && d.isinGrowth.toUpperCase() === holding.isin!.toUpperCase(),
    );
    if (byIsin) return byIsin;
  }
  const normalizeBaseName = (name: string) =>
    name
      .toLowerCase()
      .replace(/-\s*(direct|regular)\s*(plan)?.*$/i, '')
      .replace(/\s+(direct|regular)\s+(plan|growth|idcw).*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizedTarget = normalizeBaseName(holding.schemeName);
  if (normalizedTarget.length < 6) return null;

  const exactMatch = docs.find((d) => normalizeBaseName(d.schemeName) === normalizedTarget);
  if (exactMatch) return exactMatch;

  if (normalizedTarget.length >= 10) {
    const bySub = docs.find((d) => {
      const candidate = normalizeBaseName(d.schemeName);
      return (
        candidate.length >= 10 &&
        (candidate.includes(normalizedTarget) || normalizedTarget.includes(candidate))
      );
    });
    if (bySub) return bySub;
  }
  return null;
}

export function computePortfolioXRayBreakdown(
  holdings: PortfolioHoldingItem[],
  availableDocs: FundHoldingsDocument[],
): PortfolioXRayBreakdown {
  const totalPortfolioValue = holdings.reduce((s, h) => s + Math.max(0, h.marketValue), 0);
  const matchedEntries: Array<{ holding: PortfolioHoldingItem; doc: FundHoldingsDocument }> = [];

  for (const h of holdings) {
    const doc = matchHoldingToDisclosure(h, availableDocs);
    if (doc) {
      matchedEntries.push({ holding: h, doc });
    }
  }

  const mappedValue = matchedEntries.reduce((s, e) => s + Math.max(0, e.holding.marketValue), 0);
  const uniqueDocsMap = new Map<number, FundHoldingsDocument>();
  for (const { doc } of matchedEntries) {
    uniqueDocsMap.set(doc.schemeCode, doc);
  }
  const uniqueDocs = Array.from(uniqueDocsMap.values());
  const overlapPairs = computePairwiseStockOverlap(uniqueDocs);

  const disclosureDates = uniqueDocs.map((d) => d.disclosureDate).sort();
  const latestDisclosureDate = disclosureDates.at(-1) ?? null;
  const oldestDisclosureDate = disclosureDates[0] ?? null;

  const stockAgg = new Map<
    string,
    {
      isin: string;
      instrumentName: string;
      sector: string;
      marketCap: MarketCapTier;
      exposureInr: number;
      funds: Set<number>;
    }
  >();
  const capAgg = new Map<string, number>();
  const sectorAgg = new Map<string, number>();

  for (const { holding, doc } of matchedEntries) {
    for (const stock of doc.holdings) {
      const valueInr = (holding.marketValue * stock.weightPct) / 100;
      if (valueInr <= 0) continue;

      const isFalsePos = isEquityFalsePositive(stock);
      const isEq = isEquityStock(stock.marketCap, stock.isin) || isFalsePos;
      const capLabel = isFalsePos ? 'Other' : stock.marketCap;

      capAgg.set(capLabel, (capAgg.get(capLabel) ?? 0) + valueInr);

      if (isEq) {
        sectorAgg.set(stock.sector, (sectorAgg.get(stock.sector) ?? 0) + valueInr);
        const existing = stockAgg.get(stock.isin);
        if (existing) {
          existing.exposureInr += valueInr;
          existing.funds.add(doc.schemeCode);
        } else {
          stockAgg.set(stock.isin, {
            isin: stock.isin,
            instrumentName: stock.instrumentName,
            sector: stock.sector,
            marketCap: isFalsePos ? 'Other' : stock.marketCap,
            exposureInr: valueInr,
            funds: new Set([doc.schemeCode]),
          });
        }
      }
    }
  }

  const denom = mappedValue > 0 ? mappedValue : 1;

  const topStocks: AggregateStockExposure[] = Array.from(stockAgg.values())
    .map((s) => ({
      isin: s.isin,
      instrumentName: s.instrumentName,
      sector: s.sector,
      marketCap: s.marketCap,
      portfolioWeightPct: Number(((s.exposureInr / denom) * 100).toFixed(2)),
      exposureInr: Number(s.exposureInr.toFixed(2)),
      fundCount: s.funds.size,
    }))
    .sort((a, b) => b.exposureInr - a.exposureInr);

  const marketCapSplit = Array.from(capAgg.entries())
    .map(([label, valueInr]) => ({
      label,
      weightPct: Number(((valueInr / denom) * 100).toFixed(2)),
      valueInr: Number(valueInr.toFixed(2)),
    }))
    .sort((a, b) => b.valueInr - a.valueInr);

  const sectorSplit = Array.from(sectorAgg.entries())
    .map(([sector, valueInr]) => ({
      sector,
      weightPct: Number(((valueInr / denom) * 100).toFixed(2)),
      valueInr: Number(valueInr.toFixed(2)),
    }))
    .sort((a, b) => b.valueInr - a.valueInr);

  const debtXRay = computeDebtXRayBreakdown(matchedEntries, mappedValue);

  return {
    totalPortfolioValue,
    mappedValue,
    mappedCount: matchedEntries.length,
    unmappedCount: holdings.length - matchedEntries.length,
    latestDisclosureDate,
    oldestDisclosureDate,
    overlapPairs,
    topStocks,
    marketCapSplit,
    sectorSplit,
    debtXRay,
  };
}
