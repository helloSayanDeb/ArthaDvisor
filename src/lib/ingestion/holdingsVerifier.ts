import { SSF, read as xlsxRead, utils as xlsxUtils, type WorkBook, type WorkSheet } from 'xlsx';
import type {
  FundHoldingsDocument,
  MarketCapTier,
  StockHolding,
  VerificationSummary,
} from '@/types/holdings';

const ISIN_INDIAN_RE = /^IN[A-Z0-9]{10}$/;
const ISIN_GLOBAL_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const EMPTY_ISIN_PLACEHOLDER_RE = /^[-–—.]+|^(?:n\.?a\.?|nil|none)$/i;

const CASH_KEYWORDS_RE =
  /\b(treps|tri-?party|cblo|reverse repo|clearing corp\w*|ccil|accrued interest|net current assets|net receivables?|net payables?|cash margin|cash & cash|margin money|cash|margin|payable|receivable)\b/i;

const DEBT_KEYWORDS_RE =
  /\b(g-?sec|treasury bill|t-?bill|sovereign|sdl|state development loan|debenture|ncd|bond|commercial paper|certificate of deposit|cdmdf|pass through certificate|ptc|floating rate|zero coupon|mibor|repo on)\b/i;

const DEBT_RATING_RE =
  /\b(crisil|icra|care|ind\s+a|brickwork|acuite|fitch|sovereign|a1\+?|aaa|aa[+-]?|a[+-])\b/i;

const SUBTOTAL_ROW_RE =
  /^(?:sub[\s-]*total|total(?:\s*\(?[a-z0-9+]+\)?)?(?:\s+(?:equity|debt|money|cash|market|other|arbitrage|reit|aum|listed|unlisted|foreign|derivatives?|treps|below|value|repo|outstanding).*|$)?|portfolio\s+total|grand\s*total.*|net\s+assets|net\s+receivables?\s*\/\s*payables?)$|\btotal(?:\s*\([^)]+\))?\s*$/i;

const PORTFOLIO_END_ROW_RE =
  /^(?:grand\s*total(?:\s*\(?aum\)?)?|total\s+net\s+assets(?:\s*\(.*)?|net\s+assets)$/i;

const SECTION_NOISE_RE =
  /^(?:nil|none|n\.?a\.?|\(?[a-z0-9]+\)?\s*(?:listed|unlisted|privately|other|total|reits?)|equity\s*&?\s*equity|debt\s+instruments?|money\s+market|mutual\s+fund\s+units|treps\s*\/\s*reverse\s*repo\s+(?:investments|instruments)\s*$|margin\s+amount\s+for[^:]*:\s*$)/i;

const NET_RECEIVABLE_LEAF_RE = /^net\s+receivables?\s*\/\s*(?:\(?\s*)?payables?\)?$/i;

const FOOTER_SECTION_STOP_RE =
  /^(notes\s*(?:&|[:\-])|disclosure\s+pursuant|\(a\)\s*securities\s+is\s+in\s+default|\(b\)\s*total\s+value|\(c\)\s*nav\s+at|plan\s*\/?\s*option\s*\(?face\s*value|nav\s+details\s*[:\-]|debt\s+quants\s+as\s+on|this\s+product\s+is\s+suitable)/i;

const NON_PORTFOLIO_SHEET_NAME_RE =
  /^(index|summary|contents|table\s*of\s*contents|schemes?\s*list|cover|readme|notes?|legend|disclaimer|risk[\s-]*o[\s-]*meter|nav|divmast|futures?|derivatives?|hedging)$/i;

const MONTHS_MAP: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function formatValidatedIsoDate(year: number, month: number, day: number): string | null {
  const currentYear = new Date().getUTCFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > currentYear) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function normalizeValidatedIsoDate(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return null;
  return formatValidatedIsoDate(
    Number.parseInt(m[1], 10),
    Number.parseInt(m[2], 10),
    Number.parseInt(m[3], 10),
  );
}

/**
 * Extracts a YYYY-MM-DD disclosure date from free-form text (supporting ISO,
 * ordinal dates like "31st October 2026", comma without space "October 31,2026",
 * dots/slashes/hyphens "31.10.2026", and end-of-month month+year fallback).
 */
export function parseDateFromText(text: string): string | null {
  if (!text.trim()) return null;

  // 2026-10-31 or 2026_10_31
  for (const isoM of text.matchAll(
    /(?:^|[^a-z0-9])(20\d{2})[-/_](0[1-9]|1[0-2])[-/_](0[1-9]|[12]\d|3[01])(?=$|[^0-9])/gi,
  )) {
    const valid = formatValidatedIsoDate(
      Number.parseInt(isoM[1], 10),
      Number.parseInt(isoM[2], 10),
      Number.parseInt(isoM[3], 10),
    );
    if (valid) return valid;
  }

  // 31-Oct-2026, 31st October 2026, 31_Oct_2026, 31/Oct/2026, 31.Oct.2026
  for (const dmyAlpha of text.matchAll(
    /(?:^|[^a-z0-9])(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?[-\s/._]+([A-Za-z]{3,9})[-\s/._,]+(20\d{2})(?=$|[^0-9])/gi,
  )) {
    const mm = MONTHS_MAP[dmyAlpha[2].toLowerCase()];
    if (mm) {
      const valid = formatValidatedIsoDate(
        Number.parseInt(dmyAlpha[3], 10),
        Number.parseInt(mm, 10),
        Number.parseInt(dmyAlpha[1], 10),
      );
      if (valid) return valid;
    }
  }

  // October 31, 2026, October_31_2026, October 31,2026, Aug24_2026, Oct15-2026
  for (const mdyAlpha of text.matchAll(
    /(?:^|[^a-z0-9])([A-Za-z]{3,9})[-\s_]*(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:,\s*|[-\s_,]+)(20\d{2})(?=$|[^0-9])/gi,
  )) {
    const mm = MONTHS_MAP[mdyAlpha[1].toLowerCase()];
    if (mm) {
      const valid = formatValidatedIsoDate(
        Number.parseInt(mdyAlpha[3], 10),
        Number.parseInt(mm, 10),
        Number.parseInt(mdyAlpha[2], 10),
      );
      if (valid) return valid;
    }
  }

  // 31/10/2026, 31-10-26, 31.10.2026
  for (const dmyNum of text.matchAll(
    /(?:^|[^0-9])(0?[1-9]|[12]\d|3[01])[-/._](0?[1-9]|1[0-2])[-/._]((?:20)?\d{2})(?=$|[^0-9])/g,
  )) {
    const rawYear = dmyNum[3].length === 2 ? `20${dmyNum[3]}` : dmyNum[3];
    const valid = formatValidatedIsoDate(
      Number.parseInt(rawYear, 10),
      Number.parseInt(dmyNum[2], 10),
      Number.parseInt(dmyNum[1], 10),
    );
    if (valid) return valid;
  }

  return null;
}

export function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 36526 || serial > 73050) return null;
  const parsed = SSF.parse_date_code(serial);
  if (!parsed) return null;
  return formatValidatedIsoDate(parsed.y, parsed.m, parsed.d);
}

/**
 * Extracts a validated disclosure date from a workbook filename, falling back to compact
 * ddmmyyyy (e.g. 31102026) and Month_YYYY / Month_YY (e.g. Oct_2026) conventions.
 */
function parseFilenameFallbackDate(filename: string): string | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(filename);
    } catch {
      return filename;
    }
  })();

  const exact = parseDateFromText(decoded);
  if (exact) return exact;

  // Compact ddmmyyyy like 31102026
  for (const ddmmyyyy of decoded.matchAll(
    /(?:^|[^0-9])(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])(20\d{2})(?=$|[^0-9])/g,
  )) {
    const valid = formatValidatedIsoDate(
      Number.parseInt(ddmmyyyy[3], 10),
      Number.parseInt(ddmmyyyy[2], 10),
      Number.parseInt(ddmmyyyy[1], 10),
    );
    if (valid) return valid;
  }

  // Month+Year like Oct_2026, October-2026, Oct_26 (ignore day numbers like Aug31 or Aug24_2037)
  const currentYear = new Date().getUTCFullYear();
  const maxAllowedYr = currentYear % 100;
  for (const mY of decoded.matchAll(
    /(?:^|[^a-z])(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[-_\s]*(\d{2,4})(?=$|[^0-9])/gi,
  )) {
    const mmStr = MONTHS_MAP[mY[1].toLowerCase()];
    if (!mmStr) continue;
    const month = Number.parseInt(mmStr, 10);
    let year: number | null = null;
    if (mY[2].length === 2) {
      const tail = decoded.slice((mY.index ?? 0) + mY[0].length);
      if (/^(?:st|nd|rd|th)?[-_\s,]*(?:19|20)\d{2}(?=$|[^0-9])/i.test(tail)) {
        continue;
      }
      const twoDigit = Number.parseInt(mY[2], 10);
      if (twoDigit >= 15 && twoDigit <= maxAllowedYr) {
        year = 2000 + twoDigit;
      }
    } else if (mY[2].length === 4 && mY[2].startsWith('20')) {
      year = Number.parseInt(mY[2], 10);
    }
    if (year !== null) {
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const valid = formatValidatedIsoDate(year, month, lastDay);
      if (valid) return valid;
    }
  }

  return null;
}

const ROW_ISIN_GUARD_RE = /\b(?:IN[A-Z0-9]{10}|[A-Z]{2}[A-Z0-9]{9}[0-9])\b/;
const NON_DISCLOSURE_DATE_LABEL_RE =
  /\b(?:inception|allotment|launch|nfo|issue|commencement)\s*date\b/i;
const EXPLICIT_STATEMENT_DATE_LABEL_RE =
  /\b(?:as\s+on|as\s+at|as\s+of|monthly\s+portfolio|portfolio\s+statement|disclosure\s+date|period\s+ended|month\s+ended)\b/i;

function extractDateFromRowCells(row: unknown[], text: string): string | null {
  const fromText = parseDateFromText(text);
  if (fromText) return fromText;

  // Handle Excel numeric serial dates on explicit date/statement rows (e.g. SBI row: "PORTFOLIO STATEMENT AS ON :", 46326)
  if (/\b(as\s+on|as\s+at|as\s+of|portfolio|statement|month|date)\b/i.test(text)) {
    for (const cell of row) {
      if (typeof cell === 'number') {
        const fromSerial = excelSerialToIsoDate(cell);
        if (fromSerial) return fromSerial;
      }
    }
  }
  return null;
}

export function detectDisclosureDateFromRows(
  rows: unknown[][],
  options: { maxRowExclusive?: number } = {},
): string | null {
  const limit =
    options.maxRowExclusive !== undefined
      ? Math.min(25, rows.length, Math.max(0, options.maxRowExclusive))
      : Math.min(25, rows.length);

  const candidates: Array<{ row: unknown[]; text: string }> = [];
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const hasIsinCell = row.some((c) => ROW_ISIN_GUARD_RE.test(String(c ?? '').trim().toUpperCase()));
    if (hasIsinCell) continue;

    const text = row.map((c) => String(c ?? '')).join(' ');
    if (!text.trim()) continue;
    if (NON_DISCLOSURE_DATE_LABEL_RE.test(text)) continue;

    candidates.push({ row, text });
  }

  // Pass 1: Prioritize explicit portfolio statement / "as on" rows
  for (const { row, text } of candidates) {
    if (!EXPLICIT_STATEMENT_DATE_LABEL_RE.test(text)) continue;
    const found = extractDateFromRowCells(row, text);
    if (found) return found;
  }

  // Pass 2: Fallback to any remaining non-ISIN, non-inception preamble row
  for (const { row, text } of candidates) {
    const found = extractDateFromRowCells(row, text);
    if (found) return found;
  }

  return null;
}

export interface ParsedVerifiedHoldings {
  holdings: StockHolding[];
  verification: VerificationSummary;
  detectedHeaderRow: number | null;
  detectedDisclosureDate: string | null;
  scaledFromDecimal: boolean;
}

export interface ExtractedWorkbookSheet {
  sheetName: string;
  extractedSchemeTitle: string | null;
  detectedDisclosureDate: string | null;
  parsed: ParsedVerifiedHoldings;
}

function isHtmlOrPdfPayload(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return 'Payload too small to be a valid disclosure workbook';
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512));
  if (head.startsWith('%PDF-')) {
    return 'Received PDF payload instead of spreadsheet (.xlsx/.xls/.csv)';
  }
  const lower = head.trimStart().toLowerCase();
  if (
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.includes('cloudflare') ||
    lower.includes('just a moment')
  ) {
    return 'Upstream returned HTML / anti-bot challenge page instead of spreadsheet';
  }
  return null;
}

function normalizeMarketCap(rawCap: string, name: string, sector: string, isin: string): MarketCapTier {
  const combined = `${rawCap} ${name} ${sector}`.toLowerCase();
  if (CASH_KEYWORDS_RE.test(combined) || isin.startsWith('TREPS')) {
    return 'Cash / TREPS';
  }
  if (
    DEBT_KEYWORDS_RE.test(combined) ||
    DEBT_RATING_RE.test(sector) ||
    /^IN\d{2}/.test(isin) ||
    /^INE[A-Z0-9]{4}(?:07|08|14)\d{3}$/.test(isin)
  ) {
    return 'Debt / Sovereign';
  }
  if (/\blarge\b/i.test(rawCap)) return 'Large Cap';
  if (/\bmid\b/i.test(rawCap)) return 'Mid Cap';
  if (/\bsmall\b/i.test(rawCap)) return 'Small Cap';
  if (isin && !isin.startsWith('IN') && ISIN_GLOBAL_RE.test(isin)) return 'Other';
  return 'Other';
}

function parseNumericCell(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[$%,₹\s]/g, '').trim();
    if (!cleaned || cleaned === '-' || /^(?:n\.?a\.?|nil|none)$/i.test(cleaned)) return NaN;
    return Number.parseFloat(cleaned);
  }
  return NaN;
}

interface ColumnMapping {
  headerRowIdx: number;
  isinCol: number;
  nameCol: number;
  sectorCol: number;
  capCol: number;
  weightCol: number;
  qtyCol: number;
  mvCol: number;
  assignedCols: Set<number>;
}

function detectHeaderRow(rows: unknown[][]): ColumnMapping | null {
  const scanLimit = Math.min(25, rows.length);

  for (let r = 0; r < scanLimit; r++) {
    const cells = rows[r];
    if (!Array.isArray(cells) || cells.length < 2) continue;

    let isinCol = -1;
    let nameCol = -1;
    let sectorCol = -1;
    let capCol = -1;
    let weightCol = -1;
    let qtyCol = -1;
    let mvCol = -1;

    for (let c = 0; c < cells.length; c++) {
      const h = String(cells[c] ?? '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
      if (!h) continue;

      if (isinCol === -1 && /\bisin\b/.test(h)) {
        isinCol = c;
      } else if (
        nameCol === -1 &&
        /\b(instrument|company|security|issuer|stock|name of)\b/.test(h)
      ) {
        nameCol = c;
      } else if (
        weightCol === -1 &&
        /(?:%\s*(?:to|of)\s*(?:nav|net\s*assets?|aum|portfolio|total)|%\s*(?:nav|aum|net\s*assets?)|weight(?:\s*\(%\))?|allocation\s*(?:%|to\s*nav)|percentage\s*(?:to|of)?\s*(?:nav|net\s*assets?|aum)?|rounded\s*%)/i.test(
          h,
        )
      ) {
        weightCol = c;
      } else if (
        sectorCol === -1 &&
        /\b(industry|sector|rating)\b/.test(h)
      ) {
        sectorCol = c;
      } else if (
        capCol === -1 &&
        /\b(market\s*cap|cap\s*category|mcap|tier)\b/.test(h)
      ) {
        capCol = c;
      } else if (qtyCol === -1 && /\b(quantity|qty|units|shares)\b/.test(h)) {
        qtyCol = c;
      } else if (
        mvCol === -1 &&
        /\b(market\s*value|fair\s*value|market\/\s*fair\s*value|value\s*\(?in\s*lakhs?|value\s*\(?rs)/i.test(h)
      ) {
        mvCol = c;
      }
    }

    if (weightCol !== -1 && (isinCol !== -1 || nameCol !== -1)) {
      const assignedCols = new Set(
        [isinCol, nameCol, sectorCol, capCol, weightCol, qtyCol, mvCol].filter((c) => c >= 0),
      );
      return {
        headerRowIdx: r,
        isinCol,
        nameCol,
        sectorCol,
        capCol,
        weightCol,
        qtyCol,
        mvCol,
        assignedCols,
      };
    }
  }

  return null;
}

function normalizeIsinCell(rawVal: unknown): string {
  const s = String(rawVal ?? '').trim().toUpperCase();
  if (!s || EMPTY_ISIN_PLACEHOLDER_RE.test(s)) return '';
  return s;
}

function resolveNameCell(row: unknown[], mapping: ColumnMapping): string {
  if (mapping.nameCol >= 0) {
    const direct = String(row[mapping.nameCol] ?? '').trim();
    if (direct && direct !== '|' && direct !== '-') return direct;

    // Handles merged header columns like Kotak (header at col 0 spanning 0..2, data in col 2).
    // Check right columns first so unlabelled internal scrip codes on the left are skipped.
    for (const dir of [1, -1]) {
      for (let offset = 1; offset <= 3; offset++) {
        const idx = mapping.nameCol + offset * dir;
        if (idx < 0 || idx >= row.length || mapping.assignedCols.has(idx)) continue;
        const candidate = String(row[idx] ?? '').trim();
        if (
          candidate &&
          candidate.length > 2 &&
          candidate !== '|' &&
          candidate !== '-' &&
          Number.isNaN(Number(candidate))
        ) {
          return candidate;
        }
      }
    }
  }
  return '';
}

function buildEmptyParsedHoldings(warning: string): ParsedVerifiedHoldings {
  return {
    holdings: [],
    verification: {
      passed: false,
      score: 0,
      totalEquityPct: 0,
      totalWeightPct: 0,
      validIsinRatio: 0,
      warnings: [warning],
    },
    detectedHeaderRow: null,
    detectedDisclosureDate: null,
    scaledFromDecimal: false,
  };
}

/**
 * Verifies and parses a normalized row matrix (extracted from either a whole SheetJS worksheet
 * or one stacked scheme slice inside a consolidated sheet like UTI's SEBI Exposure workbook).
 */
export function verifyAndParseRows(
  rows: unknown[][],
  fallbackDate?: string | null,
): ParsedVerifiedHoldings {
  const mapping = detectHeaderRow(rows);
  if (!mapping) {
    return buildEmptyParsedHoldings(
      'Could not locate valid ISIN/Instrument/Weight headers in first 25 rows',
    );
  }

  const validatedFallbackDate = fallbackDate
    ? (normalizeValidatedIsoDate(fallbackDate) ?? parseDateFromText(fallbackDate))
    : null;
  const detectedDisclosureDate =
    detectDisclosureDateFromRows(rows, { maxRowExclusive: mapping.headerRowIdx }) ??
    validatedFallbackDate ??
    null;

  const rawExtracted: Array<{
    isin: string;
    instrumentName: string;
    sector: string;
    rawCap: string;
    weight: number;
    quantity?: number;
    marketValueLakhs?: number;
  }> = [];
  let negativeCashWeightSum = 0;

  for (let r = mapping.headerRowIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;

    const rawIsin = mapping.isinCol >= 0 ? normalizeIsinCell(row[mapping.isinCol]) : '';
    const rawName = resolveNameCell(row, mapping);

    // Stop before footer disclosures/notes once holdings extraction has started
    if (
      rawExtracted.length > 0 &&
      !rawIsin &&
      (PORTFOLIO_END_ROW_RE.test(rawName) || FOOTER_SECTION_STOP_RE.test(rawName))
    ) {
      break;
    }

    const rawSector = mapping.sectorCol >= 0 ? String(row[mapping.sectorCol] ?? '').trim() : '';
    const rawCap = mapping.capCol >= 0 ? String(row[mapping.capCol] ?? '').trim() : '';
    const weight = parseNumericCell(row[mapping.weightCol]);

    if (!Number.isFinite(weight) || weight === 0) continue;

    // Treat "Net Receivable / Payable" as a leaf cash row when followed immediately by a section Total
    const isFollowedBySectionTotal =
      !rawIsin &&
      NET_RECEIVABLE_LEAF_RE.test(rawName) &&
      (() => {
        for (let nr = r + 1; nr < Math.min(rows.length, r + 4); nr++) {
          const nextRow = rows[nr];
          if (!Array.isArray(nextRow)) continue;
          const nextName = resolveNameCell(nextRow, mapping);
          if (!nextName) continue;
          if (PORTFOLIO_END_ROW_RE.test(nextName)) return false;
          if (/^(?:sub[\s-]*)?total(?:\s*\([^)]+\))?$/i.test(nextName)) {
            const nextW = parseNumericCell(nextRow[mapping.weightCol]);
            return Number.isFinite(nextW) && Math.abs(nextW) + 1e-6 >= Math.abs(weight);
          }
          return false;
        }
        return false;
      })();
    const isSubtotalRow = SUBTOTAL_ROW_RE.test(rawName) && !isFollowedBySectionTotal;

    // Skip aggregate subtotal / grand total / section header rows
    if (!rawIsin && (isSubtotalRow || SECTION_NOISE_RE.test(rawName))) {
      continue;
    }

    const isValidIsin = ISIN_INDIAN_RE.test(rawIsin) || ISIN_GLOBAL_RE.test(rawIsin);
    const isCashLike =
      !isSubtotalRow &&
      !SECTION_NOISE_RE.test(rawName) &&
      CASH_KEYWORDS_RE.test(`${rawName} ${rawSector}`);

    // Track legitimate negative Net Current Assets / payable / derivative offset before Grand Total
    if (weight < 0) {
      if (isCashLike || isValidIsin) {
        negativeCashWeightSum += weight;
      }
      continue;
    }

    // Strict integrity rule: every security without a valid ISIN must be Cash/TREPS/Net Receivable
    if (!isValidIsin && !isCashLike) {
      continue;
    }

    const quantity = mapping.qtyCol >= 0 ? parseNumericCell(row[mapping.qtyCol]) : NaN;
    const marketValueLakhs = mapping.mvCol >= 0 ? parseNumericCell(row[mapping.mvCol]) : NaN;

    rawExtracted.push({
      isin: isValidIsin ? rawIsin : isCashLike ? 'TREPS0000001' : rawName.slice(0, 12).toUpperCase(),
      instrumentName: rawName || rawIsin,
      sector: rawSector || (isCashLike ? 'Cash & Equivalents' : 'Other'),
      rawCap,
      weight,
      quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : undefined,
      marketValueLakhs:
        Number.isFinite(marketValueLakhs) && marketValueLakhs > 0 ? marketValueLakhs : undefined,
    });
  }

  if (rawExtracted.length === 0) {
    return buildEmptyParsedHoldings('No verified holding rows extracted from worksheet');
  }

  // Unit scaling normalization: decimal (0.0452 -> 4.52%) vs percentage
  const rawWeightSum = rawExtracted.reduce((s, r) => s + r.weight, 0);
  const netRawWeightSum = rawWeightSum + negativeCashWeightSum;
  const scaledFromDecimal =
    (rawWeightSum > 0.7 && rawWeightSum <= 1.5) ||
    (negativeCashWeightSum < 0 && netRawWeightSum > 0.7 && netRawWeightSum <= 1.5);
  const scaleMultiplier = scaledFromDecimal ? 100 : 1;

  // Merge duplicate ISINs
  const mergedMap = new Map<string, StockHolding>();
  for (const item of rawExtracted) {
    const weightPct = Number((item.weight * scaleMultiplier).toFixed(4));
    const marketCap = normalizeMarketCap(
      item.rawCap,
      item.instrumentName,
      item.sector,
      item.isin,
    );
    const existing = mergedMap.get(item.isin);
    if (existing) {
      existing.weightPct = Number((existing.weightPct + weightPct).toFixed(4));
      if (item.quantity !== undefined) {
        existing.quantity = (existing.quantity ?? 0) + item.quantity;
      }
      if (item.marketValueLakhs !== undefined) {
        existing.marketValueLakhs = Number(
          ((existing.marketValueLakhs ?? 0) + item.marketValueLakhs).toFixed(2),
        );
      }
    } else {
      mergedMap.set(item.isin, {
        isin: item.isin,
        instrumentName: item.instrumentName,
        sector: item.sector,
        marketCap,
        weightPct,
        ...(item.quantity !== undefined ? { quantity: item.quantity } : {}),
        ...(item.marketValueLakhs !== undefined
          ? { marketValueLakhs: Number(item.marketValueLakhs.toFixed(2)) }
          : {}),
      });
    }
  }

  const holdings = Array.from(mergedMap.values()).sort((a, b) => b.weightPct - a.weightPct);
  const totalWeightPct = Number(
    holdings.reduce((s, h) => s + h.weightPct, 0).toFixed(2),
  );
  const netAumWeightPct = Number(
    (totalWeightPct + negativeCashWeightSum * scaleMultiplier).toFixed(2),
  );
  const totalEquityPct = Number(
    holdings
      .filter((h) => h.marketCap !== 'Debt / Sovereign' && h.marketCap !== 'Cash / TREPS')
      .reduce((s, h) => s + h.weightPct, 0)
      .toFixed(2),
  );
  const validIsinCount = holdings.filter(
    (h) => ISIN_INDIAN_RE.test(h.isin) || ISIN_GLOBAL_RE.test(h.isin) || h.isin === 'TREPS0000001',
  ).length;
  const validIsinRatio = holdings.length > 0 ? Number((validIsinCount / holdings.length).toFixed(3)) : 0;

  const grossInBand = totalWeightPct >= 97.0 && totalWeightPct <= 103.0;
  const netWithPayableOffsetInBand =
    negativeCashWeightSum < 0 &&
    totalWeightPct <= 135.0 &&
    netAumWeightPct >= 97.0 &&
    netAumWeightPct <= 103.0;
  const weightBandPassed = grossInBand || netWithPayableOffsetInBand;

  const warnings: string[] = [];
  if (!weightBandPassed) {
    warnings.push(
      `Portfolio weight sum ${totalWeightPct.toFixed(2)}% outside accepted [97.0%, 103.0%] band`,
    );
  }
  if (scaledFromDecimal) {
    warnings.push('Normalized decimal-scaled portfolio weights (×100)');
  }

  const passed = weightBandPassed && holdings.length > 0 && validIsinRatio >= 0.7;

  const effectivePct = grossInBand ? totalWeightPct : netAumWeightPct;
  const distanceFrom100 = Math.abs(100 - effectivePct);
  const score = passed
    ? Math.max(70, Math.round(100 - distanceFrom100 * 4))
    : Math.max(0, Math.round(45 - Math.min(45, Math.abs(100 - totalWeightPct))));

  return {
    holdings,
    verification: {
      passed,
      score,
      totalEquityPct,
      totalWeightPct,
      validIsinRatio,
      warnings,
    },
    detectedHeaderRow: mapping.headerRowIdx,
    detectedDisclosureDate,
    scaledFromDecimal,
  };
}

/**
 * Verifies and parses a single SheetJS worksheet into normalized holdings and verification summary.
 * Shared by single-sheet upload validation and multi-scheme workbook splitters.
 */
export function verifyAndParseWorksheet(
  ws: WorkSheet,
  fallbackDate?: string | null,
): ParsedVerifiedHoldings {
  const rows = xlsxUtils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: true,
  });
  return verifyAndParseRows(rows, fallbackDate);
}

function buildIndexLegendMap(wb: WorkBook): Map<string, string> {
  const indexMap = new Map<string, string>();
  const indexSheetName = wb.SheetNames.find((n) =>
    /^(index|summary|contents|table\s*of\s*contents|schemes?\s*list)$/i.test(n.trim()),
  );
  if (!indexSheetName) return indexMap;

  const ws = wb.Sheets[indexSheetName];
  if (!ws) return indexMap;

  const rows = xlsxUtils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const sheetSet = new Set(wb.SheetNames.map((s) => s.trim().toLowerCase()));

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const cells = row.map((c) => String(c ?? '').trim());

    // Look for a cell matching an actual sheet tab name, paired with a longer descriptive scheme name
    let matchedSheetKey: string | null = null;
    for (const cell of cells) {
      if (cell && sheetSet.has(cell.toLowerCase())) {
        matchedSheetKey = cell.toLowerCase();
        break;
      }
    }

    const bestName = cells.find(
      (c) =>
        c.length >= 8 &&
        c.length <= 200 &&
        c.toLowerCase() !== matchedSheetKey &&
        /\b(fund|scheme|etf|plan|index|bond|gilt|liquid|overnight|arbitrage|equity|hybrid|fmp|sif)\b/i.test(
          c,
        ) &&
        !/^(scheme name|index|table of contents|benchmark|risk-o-meter)/i.test(c),
    );

    if (matchedSheetKey && bestName) {
      indexMap.set(matchedSheetKey, cleanExtractedSchemeTitle(bestName));
    }
  }

  return indexMap;
}

function cleanExtractedSchemeTitle(raw: string): string {
  return raw
    .replace(/\r?\n.*$/s, '')
    .replace(/\s*\((?:erstwhile|formerly)\s+known\s+as[^)]*\)/gi, '')
    .replace(/\s*\(an open[- ]ended[^)]*\)/gi, '')
    .replace(/\s*\(an interval[^)]*\)/gi, '')
    .replace(/\s*\(a close[- ]ended[^)]*\)/gi, '')
    .replace(/^\s*(?:monthly\s+)?portfolio\s+(?:statement\s+)?of\s+/i, '')
    .replace(/\s+(?:as\s+on|for\s+(?:the\s+month\s+of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+20\d{2})\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSchemeTitleFromWorksheet(
  ws: WorkSheet,
  sheetName: string,
  indexMap: Map<string, string>,
): string | null {
  const fromIndex = indexMap.get(sheetName.trim().toLowerCase());
  if (fromIndex) return fromIndex;

  const rows = xlsxUtils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
  const limit = Math.min(10, rows.length);

  // Pass 1: SBI / explicit "SCHEME NAME :" label takes priority over AMC header rows
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < row.length - 1; c++) {
      const label = String(row[c] ?? '').trim();
      if (/^scheme\s*name\s*:?$/i.test(label)) {
        const val = String(row[c + 1] ?? '').trim();
        if (val.length >= 6) return cleanExtractedSchemeTitle(val);
      }
    }
  }

  // Pass 2: HDFC / Kotak / PPFAS / 360 ONE / Edelweiss / Union / Zerodha / HSBC preamble cells (split multiline cells & skip bare AMC/category rows)
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const rawCell = String(cell ?? '').trim();
      if (!rawCell) continue;
      for (const subLine of rawCell.split(/\r?\n+/)) {
        const text = subLine.trim();
        const withoutParens = text.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
        if (
          text.length >= 10 &&
          text.length <= 220 &&
          !/\bmutual\s+fund\b(?:\s*[-–—]\s*reg|\s*$)/i.test(withoutParens) &&
          !/^(?:domestic\s+)?mutual\s+fund\s+units$/i.test(text) &&
          !/\bregistration\s*no\b/i.test(text) &&
          /\b(fund|etf|plan|sif|bond|gilt|liquid|overnight|arbitrage|fmp|nifty|sensex|fof|index)\b/i.test(
            text,
          ) &&
          !/^(?:(?:monthly\s+)?portfolio(?:\s+statement)?(?!\s+(?:statement\s+)?of\b)|isins?|name\s+of\s+the\s+instrument|disclosure\s+pursuant)/i.test(
            text,
          )
        ) {
          return cleanExtractedSchemeTitle(text);
        }
      }
    }
  }

  return sheetName.trim().length > 2 ? sheetName.trim() : null;
}

/**
 * Splits stacked single-sheet consolidated disclosures (such as UTI Mutual Fund's Sebi Exposure
 * sheet where every scheme begins with "SCHEME: <Name>") into per-scheme row slices.
 */
function splitStackedSchemeBlocks(
  rows: unknown[][],
  sheetName: string,
): Array<{ sliceName: string; title: string | null; sliceRows: unknown[][] }> {
  const markers: Array<{ rowIdx: number; title: string }> = [];
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const text = String(cell ?? '').trim();
      const m = /^SCHEME\s*:\s*(.+)$/i.exec(text);
      if (m && m[1].trim().length >= 4) {
        markers.push({ rowIdx: Math.max(0, r - 1), title: cleanExtractedSchemeTitle(m[1]) });
        break;
      }
    }
  }

  if (markers.length < 2) return [];

  const blocks: Array<{ sliceName: string; title: string | null; sliceRows: unknown[][] }> = [];
  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].rowIdx;
    const end = i + 1 < markers.length ? markers[i + 1].rowIdx : rows.length;
    if (end - start >= 5) {
      blocks.push({
        sliceName: `${sheetName}#${i + 1}`,
        title: markers[i].title,
        sliceRows: rows.slice(start, end),
      });
    }
  }
  return blocks;
}

/**
 * Extracts every verified scheme worksheet from a single- or multi-sheet Excel/CSV workbook,
 * reading any Index/Summary legend sheet first and also splitting stacked single-sheet workbooks.
 */
export function extractAllSheetsFromWorkbook(
  payload: Buffer | Uint8Array | ArrayBuffer,
  options: { filename?: string; fallbackDate?: string | null } = {},
): ExtractedWorkbookSheet[] {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const nonSpreadsheetReason = isHtmlOrPdfPayload(bytes);
  if (nonSpreadsheetReason) return [];

  let wb: WorkBook;
  try {
    wb = xlsxRead(bytes, { type: 'array' });
  } catch {
    return [];
  }

  const indexMap = buildIndexLegendMap(wb);
  const validatedOptionFallback = options.fallbackDate
    ? (normalizeValidatedIsoDate(options.fallbackDate) ?? parseDateFromText(options.fallbackDate))
    : null;
  const filenameDate = options.filename ? parseFilenameFallbackDate(options.filename) : null;
  const fallbackDate = validatedOptionFallback ?? filenameDate ?? null;

  const extracted: ExtractedWorkbookSheet[] = [];
  for (const sheetName of wb.SheetNames) {
    if (NON_PORTFOLIO_SHEET_NAME_RE.test(sheetName.trim())) continue;
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;

    const rows = xlsxUtils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: true,
    });

    const stacked = splitStackedSchemeBlocks(rows, sheetName);
    if (stacked.length >= 2) {
      for (const block of stacked) {
        const parsed = verifyAndParseRows(block.sliceRows, fallbackDate);
        if (parsed.holdings.length === 0) continue;
        extracted.push({
          sheetName: block.sliceName,
          extractedSchemeTitle: block.title,
          detectedDisclosureDate: parsed.detectedDisclosureDate,
          parsed,
        });
      }
      continue;
    }

    const parsed = verifyAndParseRows(rows, fallbackDate);
    if (parsed.holdings.length === 0) continue;

    const extractedSchemeTitle = extractSchemeTitleFromWorksheet(ws, sheetName, indexMap);
    extracted.push({
      sheetName,
      extractedSchemeTitle,
      detectedDisclosureDate: parsed.detectedDisclosureDate,
      parsed,
    });
  }

  return extracted;
}

/**
 * Parses and verifies the highest-scoring worksheet in an Excel/CSV disclosure workbook.
 * Preserved 100% backward-compatible for single-scheme uploads and unit tests.
 */
export function verifyAndParseHoldingsWorkbook(
  payload: Buffer | Uint8Array | ArrayBuffer,
): ParsedVerifiedHoldings {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);

  const nonSpreadsheetReason = isHtmlOrPdfPayload(bytes);
  if (nonSpreadsheetReason) {
    return buildEmptyParsedHoldings(nonSpreadsheetReason);
  }

  let bestResult: ParsedVerifiedHoldings | null = null;

  try {
    const wb = xlsxRead(bytes, { type: 'array' });

    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;

      const candidate = verifyAndParseWorksheet(ws);
      if (candidate.holdings.length === 0) continue;

      if (
        !bestResult ||
        (candidate.verification.passed && !bestResult.verification.passed) ||
        candidate.verification.score > bestResult.verification.score
      ) {
        bestResult = candidate;
      }
    }
  } catch (err) {
    return buildEmptyParsedHoldings(
      `Spreadsheet parse failure: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  return (
    bestResult ??
    buildEmptyParsedHoldings(
      'Could not locate valid ISIN/Instrument/Weight headers in first 25 rows',
    )
  );
}

/**
 * Monotonic freshness guard: returns true only if incoming disclosureDate is valid
 * (within [2000, currentYear]) and equal to or newer than a valid existingDate.
 * Missing, invalid, or out-of-bounds existing dates (e.g. corrupted future dates)
 * are treated as replaceable so valid disclosures heal corrupted snapshots.
 */
export function shouldAcceptDisclosureUpdate(
  existingDoc: Pick<FundHoldingsDocument, 'disclosureDate'> | null | undefined,
  incomingDisclosureDate: string,
): boolean {
  const incomingIso = normalizeValidatedIsoDate(incomingDisclosureDate);
  if (!incomingIso) {
    return false;
  }
  const existingIso = existingDoc ? normalizeValidatedIsoDate(existingDoc.disclosureDate) : null;
  if (!existingIso) {
    return true;
  }
  return incomingIso >= existingIso;
}
