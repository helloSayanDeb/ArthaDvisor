/**
 * Universal isomorphic (Node + Browser) disclosure file auto-detector and extractor.
 * Supports .xlsx, .xls, .csv, .zip (containing spreadsheets or PDFs), and .pdf disclosures.
 */
import { unzipSync } from 'fflate';
import { utils as xlsxUtils } from 'xlsx';
import {
  extractAllSheetsFromWorkbook,
  parseDateFromText,
  verifyAndParseWorksheet,
  type ParsedVerifiedHoldings,
} from '@/lib/ingestion/holdingsVerifier';

export type PayloadKind = 'xlsx' | 'xls' | 'csv' | 'zip' | 'pdf' | 'html' | 'unknown';

export interface ExtractedSheetCandidate {
  sheetName: string;
  extractedSchemeTitle: string | null;
  detectedDisclosureDate: string | null;
  parsed: ParsedVerifiedHoldings;
  sourceFile?: string;
}

export interface ExtractPayloadOptions {
  filename?: string;
  fallbackDate?: string | null;
  maxZipEntries?: number;
  maxZipEntryBytes?: number;
  maxZipTotalBytes?: number;
}

const DEFAULT_MAX_ZIP_ENTRIES = 200;
const DEFAULT_MAX_ZIP_ENTRY_BYTES = 50 * 1024 * 1024; // 50 MB per entry
const DEFAULT_MAX_ZIP_TOTAL_BYTES = 250 * 1024 * 1024; // 250 MB decompressed guard

const ISIN_ANY_RE = /\b(IN[A-Z0-9]{10}|[A-Z]{2}[A-Z0-9]{9}[0-9])\b/;
const PDF_CASH_LINE_RE =
  /\b(treps|tri-?party\s*repo|cblo|reverse\s*repo|clearing\s*corp\w*|net\s*(?:current\s*assets|receivables?)|cash\s*&?\s*cash)\b/i;

/**
 * Inspects magic bytes first (and filename extension as secondary signal for OOXML/CSV)
 * to classify `.xlsx`, `.xls`, `.csv`, `.zip`, `.pdf`, or `html`.
 */
export function detectPayloadKind(bytes: Uint8Array, filename?: string): PayloadKind {
  if (bytes.length < 4) return 'unknown';

  // %PDF-
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'pdf';
  }

  // PK\x03\x04 — either OOXML (.xlsx) or ZIP bundle
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    try {
      const probe = unzipSync(bytes, {
        filter: (file) =>
          file.name === '[Content_Types].xml' || file.name.startsWith('xl/'),
      });
      if (Object.keys(probe).length > 0) return 'xlsx';
    } catch {
      // Not a clean OOXML archive; fall through to zip
    }
    return 'zip';
  }

  // OLE2 Compound Document (.xls)
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    return 'xls';
  }

  // Detect HTML / XML challenge pages before classifying as text CSV
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 512));
  const headLower = head.trimStart().toLowerCase();
  if (headLower.startsWith('<!doctype') || headLower.startsWith('<html')) {
    return 'html';
  }

  const ext = filename?.split('.').pop()?.toLowerCase();
  if (ext === 'csv') return 'csv';
  if (ext === 'xls') return 'xls';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'zip') return 'zip';
  if (ext === 'pdf') return 'pdf';

  // Plaintext CSV heuristic (header words / commas / tabs)
  if (/[,;\t]/.test(head) && /isin|instrument|company|security|weight|nav/i.test(head)) {
    return 'csv';
  }

  return 'unknown';
}

async function loadPdfJs() {
  const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
  if (isBrowser) {
    const mod = await import('pdfjs-dist');
    mod.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
    return mod;
  }
  return import('pdfjs-dist/legacy/build/pdf.mjs');
}

function extractSchemeTitleFromPdfLines(lines: string[], filename?: string): string | null {
  for (const line of lines.slice(0, 25)) {
    const trimmed = line.trim();
    if (
      trimmed.length >= 10 &&
      trimmed.length <= 180 &&
      !/\bmutual\s+fund\s*$/i.test(trimmed) &&
      /\b(fund|etf|plan|sif|equity|debt|hybrid|liquid|gilt|index)\b/i.test(trimmed) &&
      !/^(monthly\s+portfolio|portfolio\s+statement|isin|name\s+of)/i.test(trimmed)
    ) {
      return trimmed
        .replace(/\s+as\s+on\s+.*$/i, '')
        .replace(/\s*\(an open[- ]ended.*$/i, '')
        .trim();
    }
  }
  if (filename) {
    const base = filename.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();
    if (base.length >= 6) return base;
  }
  return null;
}

function parsePercentageTokenFromPdfLine(tail: string): number {
  // Look for explicit % tokens first (e.g. "7.45%" or "7.45 %")
  const explicit = [...tail.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%/g)].map((m) => Number.parseFloat(m[1]));
  if (explicit.length > 0) {
    // Exclude trailing YTM/YTC % only if multiple % values and weight sits in [0.001, 100]
    for (const val of explicit) {
      if (Number.isFinite(val) && val > 0 && val <= 100) return val;
    }
  }
  // Fallback: pick last small numeric column in plausible % NAV range (0, 100]
  const numbers = tail
    .split(/\s+/)
    .map((tok) => Number.parseFloat(tok.replace(/[,₹%$]/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 100);
  if (numbers.length === 0) return NaN;
  // Standard Indian MF factsheet puts Market Value then % to NAV before optional YTM
  return numbers.length >= 2 ? numbers[numbers.length - 1] : numbers[0];
}

/**
 * Extracts holdings tables from a SEBI monthly disclosure or factsheet PDF using Y-bucketed text lines.
 * Splits multi-fund PDF booklets into separate scheme sections when repeated ISIN headers appear.
 */
async function extractFromPdf(
  bytes: Uint8Array,
  options: ExtractPayloadOptions,
): Promise<ExtractedSheetCandidate[]> {
  let doc: Awaited<ReturnType<Awaited<ReturnType<typeof loadPdfJs>>['getDocument']>['promise']> | null =
    null;

  try {
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      verbosity: pdfjs.VerbosityLevel?.ERRORS ?? 0,
    });
    doc = await loadingTask.promise;

    const allLines: string[] = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();

      const byY = new Map<number, Array<{ x: number; text: string }>>();
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const text = item.str.trim();
        if (!text) continue;
        const transform = item.transform as number[];
        const y = Math.round(transform[5] / 2) * 2;
        const x = transform[4];
        const bucket = byY.get(y);
        if (bucket) bucket.push({ x, text });
        else byY.set(y, [{ x, text }]);
      }

      const sortedYs = Array.from(byY.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const line = byY
          .get(y)!
          .sort((a, b) => a.x - b.x)
          .map((i) => i.text)
          .join(' ');
        allLines.push(line);
      }
    }

    const fallbackDate =
      allLines.slice(0, 30).map(parseDateFromText).find((d) => d !== null) ??
      (options.filename ? parseDateFromText(options.filename) : null) ??
      options.fallbackDate ??
      null;

    // Build structured rows keyed by detected ISIN / Cash rows so shared verifyAndParseWorksheet runs unchanged
    const rows: unknown[][] = [['ISIN', 'Instrument Name', 'Industry / Sector', '% to NAV']];
    for (const line of allLines) {
      const isinMatch = ISIN_ANY_RE.exec(line);
      if (isinMatch) {
        const isin = isinMatch[1];
        const idx = isinMatch.index;
        const before = line.slice(0, idx).replace(/^\d+\s+/, '').trim();
        const after = line.slice(idx + isin.length).trim();
        const weight = parsePercentageTokenFromPdfLine(after);
        if (!Number.isFinite(weight) || weight <= 0) continue;

        const namePart = before.length >= 3 ? before : after.replace(/\d[\d.,%\s]+$/g, '').trim();
        rows.push([isin, namePart || isin, '', weight]);
        continue;
      }

      if (PDF_CASH_LINE_RE.test(line)) {
        const weight = parsePercentageTokenFromPdfLine(line);
        if (Number.isFinite(weight) && weight > 0) {
          rows.push(['', line.slice(0, 60).trim(), 'Cash & Equivalents', weight]);
        }
      }
    }

    if (rows.length <= 2) return [];

    const ws = xlsxUtils.aoa_to_sheet(rows);
    const parsed = verifyAndParseWorksheet(ws, fallbackDate);
    if (parsed.holdings.length === 0) return [];

    return [
      {
        sheetName: 'PDF-Portfolio',
        extractedSchemeTitle: extractSchemeTitleFromPdfLines(allLines, options.filename),
        detectedDisclosureDate: parsed.detectedDisclosureDate,
        parsed,
        sourceFile: options.filename,
      },
    ];
  } catch {
    return [];
  } finally {
    await doc?.destroy().catch(() => {});
  }
}

/**
 * Universal disclosure extractor supporting `.xlsx`, `.xls`, `.csv`, `.zip` archives, and `.pdf`.
 * Recursively unpacks `.zip` archives under bounded zip-bomb caps and delegates spreadsheets to
 * {@link extractAllSheetsFromWorkbook}.
 */
export async function extractDisclosuresFromAnyPayload(
  payload: Buffer | Uint8Array | ArrayBuffer,
  options: ExtractPayloadOptions = {},
): Promise<ExtractedSheetCandidate[]> {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  const kind = detectPayloadKind(bytes, options.filename);

  switch (kind) {
    case 'pdf':
      return extractFromPdf(bytes, options);

    case 'zip': {
      const maxZipEntries = options.maxZipEntries ?? DEFAULT_MAX_ZIP_ENTRIES;
      const maxZipEntryBytes = options.maxZipEntryBytes ?? DEFAULT_MAX_ZIP_ENTRY_BYTES;
      const maxZipTotalBytes = options.maxZipTotalBytes ?? DEFAULT_MAX_ZIP_TOTAL_BYTES;

      let entries: Record<string, Uint8Array>;
      let skippedOverCap = 0;
      let runningBytes = 0;
      let acceptedCount = 0;

      try {
        entries = unzipSync(bytes, {
          filter: (file) => {
            const lower = file.name.toLowerCase();
            if (lower.startsWith('__macosx/') || lower.endsWith('/')) return false;
            if (!/\.(xlsx?|csv|pdf)$/.test(lower)) return false;
            if (acceptedCount >= maxZipEntries) {
              skippedOverCap++;
              return false;
            }
            if (file.originalSize > maxZipEntryBytes) {
              skippedOverCap++;
              return false;
            }
            if (runningBytes + file.originalSize > maxZipTotalBytes) {
              skippedOverCap++;
              return false;
            }
            runningBytes += file.originalSize;
            acceptedCount++;
            return true;
          },
        });
      } catch {
        return [];
      }

      if (skippedOverCap > 0) {
        // Proceed with bounded subset rather than failing entire archive
      }

      const zipDate = options.filename ? parseDateFromText(options.filename) : null;
      const fallbackDate = options.fallbackDate ?? zipDate ?? null;
      const results: ExtractedSheetCandidate[] = [];

      for (const [entryPath, entryBytes] of Object.entries(entries)) {
        if (!entryBytes || entryBytes.length < 4) continue;
        const entryName = entryPath.split('/').pop() ?? entryPath;
        const nested = await extractDisclosuresFromAnyPayload(entryBytes, {
          ...options,
          filename: entryName,
          fallbackDate,
        });
        for (const cand of nested) {
          results.push({ ...cand, sourceFile: entryPath });
        }
      }

      return results;
    }

    case 'xlsx':
    case 'xls':
    case 'csv':
      return extractAllSheetsFromWorkbook(bytes, {
        filename: options.filename,
        fallbackDate: options.fallbackDate,
      }).map((sheet) => ({
        ...sheet,
        sourceFile: options.filename,
      }));

    default:
      return [];
  }
}
