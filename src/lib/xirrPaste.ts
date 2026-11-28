import type { XirrCashflow } from '@/types/finance';

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function normalizeDateToken(raw: string): string | null {
  const s = raw.trim();
  // YYYY-MM-DD or YYYY/MM/DD
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) {
    const yyyy = Number(m[1]);
    const mm = Number(m[2]);
    const dd = Number(m[3]);
    return validateYmd(yyyy, mm, dd);
  }

  // DD-MM-YYYY or DD/MM/YYYY
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(s);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    return validateYmd(yyyy, mm, dd);
  }

  // DD-MMM-YYYY or DD MMM YYYY
  m = /^(\d{1,2})[-/\s]([A-Za-z]{3})[-/\s](\d{4})$/.exec(s);
  if (m) {
    const dd = Number(m[1]);
    const mmStr = MONTHS[m[2].toLowerCase()];
    const yyyy = Number(m[3]);
    if (!mmStr) return null;
    return validateYmd(yyyy, Number(mmStr), dd);
  }

  return null;
}

function validateYmd(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseAmountToken(raw: string): number | null {
  let s = raw.trim();
  if (!s) return null;
  let negative = false;
  if (s.startsWith('(') && s.endsWith(')')) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[₹,\s]/g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) return null;
  const val = Number.parseFloat(s);
  if (!Number.isFinite(val)) return null;
  return negative ? -Math.abs(val) : val;
}

function splitPasteColumns(line: string): string[] {
  if (line.includes('\t')) return line.split('\t');
  if (line.includes(';')) return line.split(';');

  // Quoted CSV support: e.g. "2024-01-15","(1,00,000)"
  if (line.includes('"')) {
    const quotedCols: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        quotedCols.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    quotedCols.push(current.trim());
    if (quotedCols.length >= 2) return quotedCols;
  }

  // Paren-aware comma split: e.g. 2024-01-15, (1,00,000)
  const parenCommaCols = line.split(/,(?![^(]*\))/);
  if (parenCommaCols.length === 2) {
    return parenCommaCols;
  }

  // Unquoted comma-grouped amount after date: e.g. 2024-01-15, 1,25,000
  const firstCommaIdx = line.indexOf(',');
  if (firstCommaIdx > 0) {
    const first = line.slice(0, firstCommaIdx).trim();
    const rest = line.slice(firstCommaIdx + 1).trim();
    if (normalizeDateToken(first) && parseAmountToken(rest) !== null) {
      return [first, rest];
    }
  }

  return line.split(/\s{2,}/);
}

/**
 * Parses tab-separated (Excel) or comma/semicolon-separated `DATE\tAMOUNT` rows into XIRR cashflows.
 */
export function parseXirrPaste(raw: string): {
  rows: XirrCashflow[];
  errors: string[];
} {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const rows: XirrCashflow[] = [];
  const errors: string[] = [];

  lines.forEach((line, idx) => {
    const cols = splitPasteColumns(line);

    if (cols.length < 2) {
      // Skip obvious header lines
      if (idx === 0 && /date/i.test(line)) return;
      errors.push(`Line ${idx + 1}: expected Date and Amount columns.`);
      return;
    }

    const date = normalizeDateToken(cols[0]);
    const amount = parseAmountToken(cols[1]);

    if (idx === 0 && (!date || amount === null) && /date|amount|cashflow/i.test(line)) {
      return;
    }

    if (!date) {
      errors.push(`Line ${idx + 1}: invalid date "${cols[0].trim()}".`);
      return;
    }
    if (amount === null) {
      errors.push(`Line ${idx + 1}: invalid amount "${cols[1].trim()}".`);
      return;
    }

    rows.push({ date, amount });
  });

  return { rows, errors };
}

/**
 * Shifts an ISO YYYY-MM-DD date by `deltaDays` (UTC-safe).
 */
export function shiftIsoDate(iso: string, deltaDays: number): string {
  if (!Number.isFinite(deltaDays)) return iso;
  const clampedDelta = Math.max(-36_500, Math.min(36_500, Math.trunc(deltaDays)));
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() + clampedDelta);
  if (Number.isNaN(dt.getTime())) return iso;
  const yr = dt.getUTCFullYear();
  if (yr < 1900 || yr > 2100) return iso;
  return dt.toISOString().slice(0, 10);
}
