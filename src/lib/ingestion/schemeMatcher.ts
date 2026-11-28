/**
 * Fuzzy normalizer & matcher bridging extracted AMC disclosure titles / sheet legends
 * to canonical AMFI scheme codes (`Direct - Growth` preferred) plus sibling plan/option codes.
 */

export interface AmfiSchemeCandidate {
  schemeCode: number;
  schemeName: string;
  category: string;
  isinGrowth?: string | null;
}

export interface SchemeMatchResult {
  canonicalSchemeCode: number;
  schemeName: string;
  category: string;
  isinGrowth: string | null;
  amcId: string;
  score: number;
  siblingSchemeCodes: number[];
}

const PLAN_OPTION_TAIL_RE =
  /\b(direct|regular|institutional|retail|super\s*institutional|growth|idcw|dividend|bonus|payout|re-?investment|reinvest|daily|weekly|fortnightly|monthly|quarterly|half\s*yearly|annual|plan|option)\b/gi;

const PREAMBLE_NOISE_RE =
  /\b(erstwhile\s+known\s+as|an\s+open[- ]ended.*|a\s+close[- ]ended.*|mutual\s+fund|portfolio\s+statement|portfolio\s+of|monthly\s+portfolio|as\s+on|as\s+at|scheme|segregated\s+portfolio.*)\b/gi;

const DATE_NOISE_RE =
  /\b(?:(?:0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[-\s.,_/]+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-\s.,_/]*\d{2,4}\b/gi;

const WORD_SYNONYMS: Array<[RegExp, string]> = [
  [/\bfund\s+of\s+funds?\b/gi, 'fof'],
  [/\bmidcap\b/gi, 'mid cap'],
  [/\bsmallcap\b/gi, 'small cap'],
  [/\blargecap\b/gi, 'large cap'],
  [/\bmulticap\b/gi, 'multi cap'],
  [/\bflexicap\b/gi, 'flexi cap'],
  [/\btax\s*saver\b/gi, 'elss'],
  [/\bg-sec\b/gi, 'gsec'],
];

const STOP_WORDS = new Set([
  'and', 'the', 'of', 'in', 'for', 'to', 'a', 'an', 'with', 'series',
  'as', 'on', 'at', 'fund', 'portfolio', 'statement', 'monthly',
]);

/**
 * Strips AMC prefixes, plan/option suffixes, dates, and punctuation into comparable base tokens.
 */
export function normalizeBaseSchemeTokens(rawTitle: string, amcPrefixWords?: Set<string>): string[] {
  let normalized = rawTitle
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(DATE_NOISE_RE, ' ')
    .replace(PREAMBLE_NOISE_RE, ' ');

  for (const [pattern, expansion] of WORD_SYNONYMS) {
    normalized = normalized.replace(pattern, expansion);
  }

  normalized = normalized
    .replace(PLAN_OPTION_TAIL_RE, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const rawTokens = normalized.split(' ').filter(Boolean);
  const tokens: string[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tok = rawTokens[i];
    if (STOP_WORDS.has(tok)) continue;
    // Strip leading AMC house tokens like "hdfc", "sbi", "nippon" when comparing within the same AMC
    if (i < 3 && amcPrefixWords && amcPrefixWords.has(tok) && rawTokens.length > 2) continue;
    if (tok.length <= 1 && !/\d/.test(tok)) continue;
    tokens.push(tok);
  }

  return Array.from(new Set(tokens));
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter++;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function diceSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) {
    if (b.has(t)) inter++;
  }
  return (2 * inter) / (a.size + b.size);
}

function isDirectPlan(name: string): boolean {
  return /\bdirect\b/i.test(name);
}

function isGrowthOption(name: string): boolean {
  const lower = name.toLowerCase();
  if (/\bgrowth\b/i.test(lower)) return true;
  return !/\b(idcw|dividend|payout|re-?invest|bonus)\b/i.test(lower);
}

function variantPriority(scheme: AmfiSchemeCandidate): number {
  let rank = 0;
  if (isDirectPlan(scheme.schemeName)) rank += 4;
  else if (!/\bregular\b/i.test(scheme.schemeName)) rank += 1;
  if (isGrowthOption(scheme.schemeName)) rank += 2;
  return rank;
}

/**
 * Matches an extracted sheet/file scheme title against an AMC's AMFI+SIF schemes, selecting one
 * canonical Direct-Growth schemeCode and collecting all sibling plan/option codes.
 */
export function matchExtractedTitleToAmfiScheme(
  extractedTitle: string,
  amfiSchemes: AmfiSchemeCandidate[],
  amcId: string,
  minScore = 0.42,
): SchemeMatchResult | null {
  if (!extractedTitle.trim() || amfiSchemes.length === 0) return null;

  const amcPrefixWords = new Set(
    amcId
      .toLowerCase()
      .split('-')
      .filter((w) => w.length > 2),
  );

  const queryTokens = new Set(normalizeBaseSchemeTokens(extractedTitle, amcPrefixWords));
  if (queryTokens.size === 0) return null;

  const normalizedQueryFlat = Array.from(queryTokens).sort().join('|');

  let bestScore = 0;
  const scored: Array<{
    scheme: AmfiSchemeCandidate;
    tokens: Set<string>;
    flatKey: string;
    score: number;
  }> = [];

  for (const scheme of amfiSchemes) {
    const schemeTokensArr = normalizeBaseSchemeTokens(scheme.schemeName, amcPrefixWords);
    const schemeTokens = new Set(schemeTokensArr);
    if (schemeTokens.size === 0) continue;

    const flatKey = schemeTokensArr.slice().sort().join('|');
    let score =
      flatKey === normalizedQueryFlat
        ? 1.0
        : 0.6 * jaccardSimilarity(queryTokens, schemeTokens) +
          0.4 * diceSimilarity(queryTokens, schemeTokens);

    // Penalize mismatches on critical index/segregated/number qualifiers (e.g. Nifty 50 vs Nifty 100)
    for (const numTok of queryTokens) {
      if (/^\d+$/.test(numTok) && !schemeTokens.has(numTok)) {
        score *= 0.65;
      }
    }
    const querySegregated = /\bsegregated\b/i.test(extractedTitle);
    const schemeSegregated = /\bsegregated\b/i.test(scheme.schemeName);
    if (querySegregated !== schemeSegregated) {
      score *= 0.5;
    }

    if (score >= minScore) {
      scored.push({ scheme, tokens: schemeTokens, flatKey, score });
      if (score > bestScore) bestScore = score;
    }
  }

  if (scored.length === 0 || bestScore < minScore) return null;

  // Prefer exact/highest scoring family first
  scored.sort((a, b) => b.score - a.score || variantPriority(b.scheme) - variantPriority(a.scheme));
  const best = scored[0];

  // Gather all sibling plan/option variants sharing the winning base token family
  const siblings = amfiSchemes.filter((s) => {
    const sToks = new Set(normalizeBaseSchemeTokens(s.schemeName, amcPrefixWords));
    const sFlat = Array.from(sToks).sort().join('|');
    if (sFlat === best.flatKey) return true;
    return jaccardSimilarity(best.tokens, sToks) >= 0.85;
  });

  const sortedSiblings = siblings
    .slice()
    .sort((a, b) => variantPriority(b) - variantPriority(a) || a.schemeCode - b.schemeCode);

  const canonical = sortedSiblings[0] ?? best.scheme;

  return {
    canonicalSchemeCode: canonical.schemeCode,
    schemeName: canonical.schemeName,
    category: canonical.category,
    isinGrowth: canonical.isinGrowth ?? null,
    amcId,
    score: Number(best.score.toFixed(3)),
    siblingSchemeCodes: sortedSiblings.map((s) => s.schemeCode),
  };
}
