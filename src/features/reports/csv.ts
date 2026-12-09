/**
 * CSV for spreadsheet programs (FR-RPT-04): UTF-8 with BOM so Excel reads Turkish letters, `;` as separator and decimal
 * commas as in Turkish Excel, CRLF line ends. Cells that a spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab,
 * carriage return) get a leading apostrophe (CSV injection, OWASP). Safe for server code.
 */
export type CsvCell = string | number | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvCell): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: readonly (readonly CsvCell[])[]): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(';'));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** Minor units → "1234,50" (no thousands separator, decimal comma), for Turkish spreadsheets. */
export const csvAmount = (minor: number) => {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
};

/** A download response for a CSV body. `name` is ASCII (e.g. `randevular-2026-12-01_2026-12-31.csv`). */
export function csvResponse(body: string, name: string): Response {
  return new Response(body, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'cache-control': 'no-store',
    },
  });
}
