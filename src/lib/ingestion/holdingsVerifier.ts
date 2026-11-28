import { read as xlsxRead, utils as xlsxUtils } from 'xlsx';
import type {
  FundHoldingsDocument,
  MarketCapTier,
  StockHolding,
  VerificationSummary,
} from '@/types/holdings';

const ISIN_INDIAN_RE = /^IN[A-Z0-9]{10}$/;
const ISIN_GLOBAL_RE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;
const CASH_KEYWORDS_RE = /\b(treps|tri-?party|cblo|reverse repo|net current assets|cash|margin|payable|receivable)\b/i;
const DEBT_KEYWORDS_RE = /\b(g-?sec|treasury bill|t-?bill|sovereign|sdl|debenture|ncd|bond|commercial paper|certificate of deposit)\b/i;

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

function detectDisclosureDateFromRows(rows: unknown[][]): string | null {
  const limit = Math.min(25, rows.length);
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    const text = row.map((c) => String(c ?? '')).join(' ');
    if (!text.trim()) continue;

    // 2026-10-31
    const isoM = /\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/.exec(text);
    if (isoM) return `${isoM[1]}-${isoM[2]}-${isoM[3]}`;

    // 31-Oct-2026 or 31 Oct 2026 or 31/Oct/2026
    const dmyAlpha = /\b(0?[1-9]|[12]\d|3[01])[-\s/]([A-Za-z]{3,9})[-\s/,]+(20\d{2})\b/.exec(text);
    if (dmyAlpha) {
      const mm = MONTHS_MAP[dmyAlpha[2].toLowerCase()];
      if (mm) return `${dmyAlpha[3]}-${mm}-${dmyAlpha[1].padStart(2, '0')}`;
    }

    // October 31, 2026
    const mdyAlpha = /\b([A-Za-z]{3,9})\s+(0?[1-9]|[12]\d|3[01]),?\s+(20\d{2})\b/.exec(text);
    if (mdyAlpha) {
      const mm = MONTHS_MAP[mdyAlpha[1].toLowerCase()];
      if (mm) return `${mdyAlpha[3]}-${mm}-${mdyAlpha[2].padStart(2, '0')}`;
    }

    // 31/10/2026 or 31-10-2026
    const dmyNum = /\b(0?[1-9]|[12]\d|3[01])[-/](0?[1-9]|1[0-2])[-/](20\d{2})\b/.exec(text);
    if (dmyNum) {
      return `${dmyNum[3]}-${dmyNum[2].padStart(2, '0')}-${dmyNum[1].padStart(2, '0')}`;
    }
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
  if (DEBT_KEYWORDS_RE.test(combined) || isin.startsWith('IN00')) {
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
    const cleaned = val.replace(/[%,₹\s]/g, '').trim();
    if (!cleaned || cleaned === '-' || /^n\.?a\.?$/i.test(cleaned)) return NaN;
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
        /(%\s*(to|of)?\s*(nav|net\s*assets?|aum|portfolio)?|weight|allocation|percent)/i.test(h)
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
        /\b(market\s*value|fair\s*value|value\s*\(?in\s*lakhs\)?)\b/.test(h)
      ) {
        mvCol = c;
      }
    }

    if (weightCol !== -1 && (isinCol !== -1 || nameCol !== -1)) {
      return {
        headerRowIdx: r,
        isinCol,
        nameCol,
        sectorCol,
        capCol,
        weightCol,
        qtyCol,
        mvCol,
      };
    }
  }

  return null;
}

export function verifyAndParseHoldingsWorkbook(
  payload: Buffer | Uint8Array | ArrayBuffer,
): ParsedVerifiedHoldings {
  const bytes =
    payload instanceof Uint8Array
      ? payload
      : new Uint8Array(payload);

  const nonSpreadsheetReason = isHtmlOrPdfPayload(bytes);
  if (nonSpreadsheetReason) {
    return {
      holdings: [],
      verification: {
        passed: false,
        score: 0,
        totalEquityPct: 0,
        totalWeightPct: 0,
        validIsinRatio: 0,
        warnings: [nonSpreadsheetReason],
      },
      detectedHeaderRow: null,
      detectedDisclosureDate: null,
      scaledFromDecimal: false,
    };
  }

  let bestResult: ParsedVerifiedHoldings | null = null;

  try {
    const wb = xlsxRead(bytes, { type: 'array' });

    for (const sheetName of wb.SheetNames) {
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;
      const rows = xlsxUtils.sheet_to_json<unknown[]>(ws, {
        header: 1,
        defval: '',
        blankrows: true,
      });

      const mapping = detectHeaderRow(rows);
      if (!mapping) continue;
      const detectedDisclosureDate = detectDisclosureDateFromRows(rows);

      const rawExtracted: Array<{
        isin: string;
        instrumentName: string;
        sector: string;
        rawCap: string;
        weight: number;
        quantity?: number;
        marketValueLakhs?: number;
      }> = [];

      for (let r = mapping.headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r];
        if (!Array.isArray(row)) continue;

        const rawIsin = mapping.isinCol >= 0 ? String(row[mapping.isinCol] ?? '').trim().toUpperCase() : '';
        const rawName = mapping.nameCol >= 0 ? String(row[mapping.nameCol] ?? '').trim() : '';
        const rawSector = mapping.sectorCol >= 0 ? String(row[mapping.sectorCol] ?? '').trim() : '';
        const rawCap = mapping.capCol >= 0 ? String(row[mapping.capCol] ?? '').trim() : '';
        const weight = parseNumericCell(row[mapping.weightCol]);

        if (!Number.isFinite(weight) || weight <= 0) continue;

        // Skip aggregate subtotal / grand total rows
        if (
          /^(sub\s*total|total|grand\s*total|equity\s*&?\s*equity\s*related|net\s*receivables\/payables)/i.test(
            rawName,
          ) &&
          !rawIsin
        ) {
          continue;
        }

        const isValidIsin = ISIN_INDIAN_RE.test(rawIsin) || ISIN_GLOBAL_RE.test(rawIsin);
        const isCashLike = CASH_KEYWORDS_RE.test(`${rawName} ${rawSector}`);
        if (!isValidIsin && !isCashLike) {
          if (!rawName || rawIsin.length > 0) continue;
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

      if (rawExtracted.length === 0) continue;

      // Unit scaling normalization: decimal (0.0452 -> 4.52%) vs percentage
      const rawWeightSum = rawExtracted.reduce((s, r) => s + r.weight, 0);
      const scaledFromDecimal = rawWeightSum > 0.7 && rawWeightSum <= 1.5;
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

      const warnings: string[] = [];
      if (totalWeightPct < 97.0 || totalWeightPct > 103.0) {
        warnings.push(
          `Portfolio weight sum ${totalWeightPct.toFixed(2)}% outside accepted [97.0%, 103.0%] band`,
        );
      }
      if (scaledFromDecimal) {
        warnings.push('Normalized decimal-scaled portfolio weights (×100)');
      }

      const weightBandPassed = totalWeightPct >= 97.0 && totalWeightPct <= 103.0;
      const passed = weightBandPassed && holdings.length > 0 && validIsinRatio >= 0.7;

      const distanceFrom100 = Math.abs(100 - totalWeightPct);
      const score = passed
        ? Math.max(70, Math.round(100 - distanceFrom100 * 4))
        : Math.max(0, Math.round(45 - Math.min(45, distanceFrom100)));

      const candidate: ParsedVerifiedHoldings = {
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

      if (!bestResult || (candidate.verification.passed && !bestResult.verification.passed) || candidate.verification.score > bestResult.verification.score) {
        bestResult = candidate;
      }
    }
  } catch (err) {
    return {
      holdings: [],
      verification: {
        passed: false,
        score: 0,
        totalEquityPct: 0,
        totalWeightPct: 0,
        validIsinRatio: 0,
        warnings: [`Spreadsheet parse failure: ${err instanceof Error ? err.message : String(err)}`],
      },
      detectedHeaderRow: null,
      detectedDisclosureDate: null,
      scaledFromDecimal: false,
    };
  }

  return (
    bestResult ?? {
      holdings: [],
      verification: {
        passed: false,
        score: 0,
        totalEquityPct: 0,
        totalWeightPct: 0,
        validIsinRatio: 0,
        warnings: ['Could not locate valid ISIN/Instrument/Weight headers in first 25 rows'],
      },
      detectedHeaderRow: null,
      detectedDisclosureDate: null,
      scaledFromDecimal: false,
    }
  );
}

/**
 * Monotonic freshness guard: returns true only if incoming disclosureDate is
 * equal to or newer than existingDate (never overwrites newer data with stale data).
 */
export function shouldAcceptDisclosureUpdate(
  existingDoc: Pick<FundHoldingsDocument, 'disclosureDate'> | null | undefined,
  incomingDisclosureDate: string,
): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(incomingDisclosureDate)) {
    return false;
  }
  if (!existingDoc || !/^\d{4}-\d{2}-\d{2}$/.test(existingDoc.disclosureDate)) {
    return true;
  }
  return incomingDisclosureDate >= existingDoc.disclosureDate;
}
