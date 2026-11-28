import type {
  AmfiCategoriesResponse,
  AmfiCategoryScheme,
  OptionType,
  PlanType,
} from '@/types/mf';

type AmfiRowFormat = 'live_8col' | 'legacy_8col' | 'legacy_6col';

const STRICT_POSITIVE_FLOAT_RE = /^(?:\d+(?:\.\d*)?|\.\d+)$/;

function detectPlanType(text: string): PlanType {
  const lower = text.toLowerCase();
  if (/\bdirect\b/.test(lower)) {
    return 'Direct';
  }
  if (/\bregular\b/.test(lower)) {
    return 'Regular';
  }
  return 'Unknown';
}

function detectOptionType(text: string): OptionType {
  const lower = text.toLowerCase();
  const segments = lower.split(/\s*-\s*/);
  const tail = segments[segments.length - 1] ?? lower;

  // If the trailing option segment explicitly ends with Bonus (not Growth/IDCW), classify as Other
  if (
    /\bbonus(?:\s+option)?\s*$/i.test(tail) &&
    !/\b(idcw|payout|re-?invest(?:ment)?|div(?:idend)?)\s*$/i.test(tail)
  ) {
    return 'Other';
  }

  const hasGrowth =
    /\bgrowth\b(?!\s+(?:fund|mid\s*cap|cap|opportunit\w*|50|etf|index|equity|stock|value|leaders|series)\b)/.test(
      lower,
    );
  const hasIdcw =
    /\b(idcw|payout|re-?invest(?:ment)?|income\s+distribution(?:\s+cum\s+capital\s+withdrawal)?)\b/.test(
      lower,
    ) ||
    /\bdiv(?:idend)?\.?(?!\w)(?!\s+(?:yield|opportunit\w*|leader\w*|aristocrat\w*|star\w*|50|index|etf|fund)\b)/.test(
      lower,
    );

  if (hasGrowth && !hasIdcw) return 'Growth';
  if (hasIdcw && !hasGrowth) return 'IDCW';
  if (hasGrowth && hasIdcw) {
    if (
      /\b(idcw|payout|re-?invest(?:ment)?|div(?:idend)?|income\s+distribution)\b/.test(
        tail,
      )
    ) {
      return 'IDCW';
    }
    if (/\bgrowth\b/.test(tail)) {
      return 'Growth';
    }
    return 'IDCW';
  }
  return 'Other';
}

export function classifySchemeName(schemeName: string): {
  planType: PlanType;
  optionType: OptionType;
} {
  return {
    planType: detectPlanType(schemeName),
    optionType: detectOptionType(schemeName),
  };
}

function detectHeaderFormat(headerLine: string): AmfiRowFormat | null {
  const cols = headerLine.split(';').map((c) => c.trim().toLowerCase());
  if (cols.length >= 8 && cols[4]?.includes('plan') && cols[5]?.includes('option')) {
    return 'live_8col';
  }
  if (cols.length >= 8 && (cols[4]?.includes('net asset value') || cols[4] === 'nav')) {
    return 'legacy_8col';
  }
  if (cols.length === 6 && (cols[4]?.includes('net asset value') || cols[4] === 'nav')) {
    return 'legacy_6col';
  }
  return null;
}

function inferRowFormat(
  parts: string[],
  headerFormat: AmfiRowFormat | null,
): AmfiRowFormat {
  if (headerFormat === 'live_8col' && parts.length >= 8) {
    return 'live_8col';
  }
  if (headerFormat === 'legacy_8col' && parts.length >= 8) {
    return 'legacy_8col';
  }
  if (headerFormat === 'legacy_6col' || parts.length < 8) {
    return 'legacy_6col';
  }

  const p4 = parts[4]?.trim() ?? '';
  const p5 = parts[5]?.trim() ?? '';
  if (STRICT_POSITIVE_FLOAT_RE.test(p4)) {
    return 'legacy_8col';
  }
  if (/^(?:n\.?a\.?|-)$/i.test(p4) && /^(?:n\.?a\.?|-)$/i.test(p5)) {
    return 'legacy_8col';
  }
  return 'live_8col';
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasDashSegment(text: string, candidate: string): boolean {
  const needle = candidate.trim().toLowerCase();
  if (!needle) return false;
  return text
    .split(/\s*-\s*/)
    .some((seg) => seg.trim().toLowerCase() === needle);
}

function buildDescriptiveSchemeName(
  rawName: string,
  rawPlan: string,
  rawOption: string,
): string {
  let combined = rawName;
  if (rawPlan && !hasDashSegment(combined, rawPlan)) {
    combined = `${combined} - ${rawPlan}`;
  }

  let normalizedOption = rawOption.trim();
  if (rawPlan) {
    normalizedOption = normalizedOption
      .replace(new RegExp(`^${escapeRegExp(rawPlan)}(?:\\s*-\\s*|\\s+|$)`, 'i'), '')
      .trim();
  }

  const planKeyword = detectPlanType(rawPlan);
  if (planKeyword !== 'Unknown') {
    normalizedOption = normalizedOption
      .replace(new RegExp(`^${planKeyword}(?:\\s+Plan)?(?:\\s*-\\s*|\\s+|$)`, 'i'), '')
      .replace(new RegExp(`(?:\\s*-\\s*|\\s+)${planKeyword}(?:\\s+Plan)?$`, 'i'), '')
      .trim();
  }
  normalizedOption = normalizedOption.replace(/^[\s-]+|[\s-]+$/g, '').trim();

  if (
    normalizedOption &&
    normalizedOption.toLowerCase() !== rawPlan.toLowerCase() &&
    !hasDashSegment(combined, normalizedOption)
  ) {
    combined = `${combined} - ${normalizedOption}`;
  }
  return combined;
}

export function amcNameToSlug(amcName: string): string {
  return amcName
    .toLowerCase()
    .replace(/mutual fund/gi, '')
    .replace(/asset management.*$/gi, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function parseAmfiNavAllToCategories(
  text: string,
  options: {
    categoryFilter?: string | null;
    planFilter?: string | null;
    fetchedAt?: string;
  } = {},
): AmfiCategoriesResponse {
  const lines = text.split(/\r?\n/);
  const schemesByCategory: Record<string, AmfiCategoryScheme[]> = {};

  let currentAmc = '';
  let currentCategory = 'Uncategorised';
  let headerFormat: AmfiRowFormat | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (/^Scheme Code;/i.test(line)) {
      headerFormat = detectHeaderFormat(line) ?? headerFormat;
      continue;
    }

    const headerMatch = line.match(
      /^(Open Ended|Close Ended|Interval(?:\s+Fund)?)\s+Schemes\s*\((.+)\)$/i,
    );
    if (headerMatch) {
      currentCategory = headerMatch[2].trim();
      continue;
    }

    if (!line.includes(';') && line.length > 3) {
      currentAmc = line;
      continue;
    }

    const parts = line.split(';');
    if (parts.length < 6) continue;

    const schemeCode = Number.parseInt(parts[0]?.trim() ?? '', 10);
    if (!Number.isFinite(schemeCode) || schemeCode <= 0) continue;

    const rawIsin1 = parts[1]?.trim() ?? '';
    const isinGrowth = rawIsin1 && rawIsin1 !== '-' && rawIsin1.length >= 10 ? rawIsin1 : null;
    const rawSchemeName = parts[3]?.trim() ?? '';
    if (!rawSchemeName) continue;

    const rowFormat = inferRowFormat(parts, headerFormat);

    let schemeName = rawSchemeName;
    let rawNav = '';
    let navDate = '—';
    let planType: PlanType = 'Unknown';
    let optionType: OptionType = 'Other';

    if (rowFormat === 'live_8col') {
      const rawPlan = parts[4]?.trim() ?? '';
      const rawOption = parts[5]?.trim() ?? '';
      rawNav = parts[6]?.trim() ?? '';
      navDate = (parts[7] ?? parts[parts.length - 1] ?? '').trim() || '—';

      schemeName = buildDescriptiveSchemeName(rawSchemeName, rawPlan, rawOption);

      planType = detectPlanType(rawPlan);
      if (planType === 'Unknown' && rawOption) {
        planType = detectPlanType(rawOption);
      }
      if (planType === 'Unknown') {
        planType = detectPlanType(rawSchemeName);
      }

      optionType = detectOptionType(rawOption);
      if (optionType === 'Other') {
        optionType = detectOptionType(rawSchemeName);
      }
    } else {
      rawNav = parts[4]?.trim() ?? '';
      navDate = (parts[parts.length - 1] ?? '').trim() || '—';
      const classified = classifySchemeName(schemeName);
      planType = classified.planType;
      optionType = classified.optionType;
    }

    if (!STRICT_POSITIVE_FLOAT_RE.test(rawNav)) continue;
    const nav = Number.parseFloat(rawNav);
    if (!Number.isFinite(nav) || nav <= 0) continue;

    if (
      options.categoryFilter &&
      options.categoryFilter.toLowerCase() !== 'all' &&
      currentCategory.toLowerCase() !== options.categoryFilter.toLowerCase()
    ) {
      continue;
    }

    if (
      options.planFilter &&
      options.planFilter.toLowerCase() !== 'all' &&
      planType.toLowerCase() !== options.planFilter.toLowerCase()
    ) {
      continue;
    }

    if (!schemesByCategory[currentCategory]) {
      schemesByCategory[currentCategory] = [];
    }

    schemesByCategory[currentCategory].push({
      schemeCode,
      isinGrowth,
      schemeName,
      amcName: currentAmc || 'Unknown AMC',
      category: currentCategory,
      nav,
      navDate,
      planType,
      optionType,
    });
  }

  const categories = Object.keys(schemesByCategory).sort((a, b) => a.localeCompare(b));
  const totalSchemes = categories.reduce((sum, cat) => sum + schemesByCategory[cat].length, 0);

  return {
    categories,
    schemesByCategory,
    totalSchemes,
    fetchedAt: options.fetchedAt ?? new Date().toISOString(),
  };
}
