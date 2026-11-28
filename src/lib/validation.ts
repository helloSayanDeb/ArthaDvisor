/**
 * Validates an ISO-8601 calendar date string (`YYYY-MM-DD`) and confirms it
 * represents an actual calendar date (rejecting e.g. `9999-99-99` or `2026-02-30`).
 */
export function isValidIsoCalendarDate(raw: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!m) return false;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Validates AMFI TER month string (`MM-YYYY`), ensuring month is `01..12`.
 */
export function isValidAmfiMonth(raw: string): boolean {
  const m = /^(\d{2})-(\d{4})$/.exec(raw.trim());
  if (!m) return false;
  const month = Number.parseInt(m[1], 10);
  const year = Number.parseInt(m[2], 10);
  return month >= 1 && month <= 12 && year >= 1990 && year <= 2100;
}

/**
 * Validates a positive integer identifier string (e.g. AMFI MF_ID / catId / scheme id).
 */
export function isPositiveIntString(raw: string): boolean {
  if (!/^\d{1,8}$/.test(raw.trim())) return false;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isSafeInteger(n) && n > 0;
}
