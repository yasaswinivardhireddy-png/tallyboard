import { dimension, measure, type QueryResult, type QuerySpec, type SalesRow } from '@tallyboard/core';

/**
 * Quotes a cell when it needs it. A cell that starts with = + - or @ is run as a formula by spreadsheet programs,
 * so text like that gets an apostrophe in front.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export const toCsv = (rows: (string | number | null | undefined)[][]): string => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');

export function resultToCsv(spec: QuerySpec, result: QueryResult): string {
  const hasPrevious = result.rows.some((row) => row.previous);
  const header = [
    ...(spec.grain ? ['Date'] : []),
    ...spec.dimensions.map((id) => dimension(id).label),
    ...spec.measures.map((id) => measure(id).label),
    ...(hasPrevious ? spec.measures.map((id) => `${measure(id).label} (before)`) : []),
  ];
  return toCsv([
    header,
    ...result.rows.map((row) => [
      ...(row.time ? [row.time] : []),
      ...row.keys,
      ...row.values,
      ...(hasPrevious ? (row.previous ?? []) : []),
    ]),
  ]);
}

export function rowsToCsv(rows: readonly SalesRow[]): string {
  const columns = ['date', 'store', 'state', 'department', 'channel', 'sales', 'units', 'orders', 'margin', 'returns'] as const;
  return toCsv([[...columns], ...rows.map((row) => columns.map((column) => row[column]))]);
}

export function download(name: string, text: string): void {
  // The byte order mark makes Excel read the file as UTF-8.
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
