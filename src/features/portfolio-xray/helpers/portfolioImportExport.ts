import { exportToCsv } from '@/lib/exportCsv';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import type { ParsedCasResult, PortfolioHoldingItem } from '@/types/portfolio';

function parseRfc4180Csv(csvText: string): string[][] {
  const normalized = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length !== 0) {
        throw new Error('Malformed CSV: unexpected quote inside unquoted field.');
      }
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed CSV: unclosed quoted field.');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export function parsePortfolioCsv(csvText: string): ParsedCasResult {
  const rows = parseRfc4180Csv(csvText);
  if (rows.length < 2) {
    throw new Error('CSV must contain a header row and at least one holding row.');
  }

  const headers = rows[0].map((h) => h.trim());
  const expectedCols = headers.length;
  const idx = (name: string) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());

  const nameIdx = idx('schemeName');
  const marketValIdx = idx('marketValue');
  const unitsIdx = idx('units');
  if (nameIdx === -1 || (marketValIdx === -1 && unitsIdx === -1)) {
    throw new Error('CSV header must include schemeName and marketValue or units.');
  }

  const holdings: PortfolioHoldingItem[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length !== expectedCols) {
      throw new Error(`CSV row ${r + 1} has ${row.length} columns, expected ${expectedCols}.`);
    }

    const get = (col: string) => {
      const cIdx = idx(col);
      return cIdx >= 0 ? row[cIdx]?.trim() ?? '' : '';
    };

    const schemeName = get('schemeName');
    if (!schemeName) {
      throw new Error(`CSV row ${r + 1} is missing schemeName.`);
    }

    const rawCode = Number.parseInt(get('schemeCode'), 10);
    const schemeCode = Number.isFinite(rawCode) && rawCode > 0 ? rawCode : null;
    const units = Number.parseFloat(get('units') || '0');
    const nav = Number.parseFloat(get('nav') || '0');
    const costValue = Number.parseFloat(get('costValue') || '0');
    const marketValueRaw = Number.parseFloat(get('marketValue') || '0');
    const marketValue =
      Number.isFinite(marketValueRaw) && marketValueRaw > 0
        ? marketValueRaw
        : Number.isFinite(units) && Number.isFinite(nav)
          ? units * nav
          : 0;

    if (!Number.isFinite(marketValue) || marketValue <= 0) {
      throw new Error(`CSV row ${r + 1} has invalid units/marketValue.`);
    }

    const rawPlan = get('planType');
    const planType =
      rawPlan === 'Direct' || rawPlan === 'Regular' || rawPlan === 'Unknown'
        ? rawPlan
        : classifySchemeName(schemeName).planType;

    holdings.push({
      id: `csv-${r}-${schemeCode ?? schemeName.slice(0, 10)}`,
      folioNumber: get('folioNumber') || 'IMPORT',
      schemeCode,
      isin: get('isin') || null,
      schemeName,
      amcName: get('amcName') || '',
      planType,
      category: get('category') || 'Mutual Fund',
      units: Number.isFinite(units) ? units : 0,
      nav: Number.isFinite(nav) ? nav : 0,
      navDate: get('navDate') || new Date().toISOString().slice(0, 10),
      costValue: Number.isFinite(costValue) ? costValue : 0,
      marketValue,
      xirrPct: null,
      transactions: [],
    });
  }

  return {
    investorName: null,
    statementPeriod: null,
    sourceFormat: 'CSV_JSON',
    holdings,
    warnings: [],
    parsedAt: new Date().toISOString(),
  };
}

export function parsePortfolioJson(jsonText: string): ParsedCasResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Invalid JSON syntax. Please check the pasted JSON payload.');
  }

  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { holdings?: unknown }).holdings)
      ? ((parsed as { holdings: unknown[] }).holdings)
      : [];

  if (rawItems.length === 0) {
    throw new Error('JSON must contain a non-empty holdings array.');
  }

  const holdings: PortfolioHoldingItem[] = rawItems.map((item, idx) => {
    const obj = typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
    const schemeName = String(obj.schemeName ?? '').trim();
    const marketValue = Number(obj.marketValue ?? 0);
    if (!schemeName || !Number.isFinite(marketValue) || marketValue <= 0) {
      throw new Error(`Holding at index ${idx} is missing valid schemeName or positive marketValue.`);
    }
    const { planType } = classifySchemeName(schemeName);
    const rawPlan = obj.planType;
    return {
      id: String(obj.id ?? `json-${idx + 1}`),
      folioNumber: String(obj.folioNumber ?? 'IMPORT'),
      schemeCode:
        typeof obj.schemeCode === 'number' && obj.schemeCode > 0 ? obj.schemeCode : null,
      isin: typeof obj.isin === 'string' && obj.isin ? obj.isin : null,
      schemeName,
      amcName: String(obj.amcName ?? ''),
      planType:
        rawPlan === 'Direct' || rawPlan === 'Regular' || rawPlan === 'Unknown'
          ? rawPlan
          : planType,
      category: String(obj.category ?? 'Mutual Fund'),
      units: Number(obj.units ?? 0) || 0,
      nav: Number(obj.nav ?? 0) || 0,
      navDate: String(obj.navDate ?? new Date().toISOString().slice(0, 10)),
      costValue: Number(obj.costValue ?? 0) || 0,
      marketValue,
      xirrPct: typeof obj.xirrPct === 'number' ? obj.xirrPct : null,
      transactions: Array.isArray(obj.transactions) ? (obj.transactions as PortfolioHoldingItem['transactions']) : [],
    };
  });

  const obj = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  return {
    investorName: typeof obj.investorName === 'string' ? obj.investorName : null,
    statementPeriod: typeof obj.statementPeriod === 'string' ? obj.statementPeriod : null,
    sourceFormat: 'CSV_JSON',
    holdings,
    warnings: [],
    parsedAt: new Date().toISOString(),
  };
}

export function exportPortfolioHoldingsCsv(holdings: PortfolioHoldingItem[]): void {
  const rows = holdings.map((h) => ({
    schemeCode: h.schemeCode ?? '',
    schemeName: h.schemeName,
    folioNumber: h.folioNumber,
    isin: h.isin ?? '',
    amcName: h.amcName,
    planType: h.planType,
    category: h.category,
    units: h.units,
    nav: h.nav,
    navDate: h.navDate,
    costValue: h.costValue,
    marketValue: h.marketValue,
  }));

  exportToCsv('arthadvisor-portfolio-holdings.csv', rows, [
    'schemeCode',
    'schemeName',
    'folioNumber',
    'isin',
    'amcName',
    'planType',
    'category',
    'units',
    'nav',
    'navDate',
    'costValue',
    'marketValue',
  ]);
}
