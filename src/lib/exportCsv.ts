function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvString(
  rows: ReadonlyArray<Record<string, unknown>>,
  columns?: string[],
): string {
  if (rows.length === 0) return '';
  const headers = columns && columns.length > 0 ? columns : Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
  ];
  return lines.join('\r\n');
}

export function exportToCsv(
  filename: string,
  rows: ReadonlyArray<Record<string, unknown>>,
  columns?: string[],
): void {
  const csv = buildCsvString(rows, columns);
  if (!csv) return;
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
