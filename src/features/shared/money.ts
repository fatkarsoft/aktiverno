/** TRY amounts in the UI: kuruş (minor units) ↔ Turkish notation. Safe for server and client components. */
/** "1.250,50" / "1250.5" / "1250" → minor units; null when empty; NaN when not a number. */
export function parseLira(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  // Turkish: "." groups thousands, "," is the decimal separator. Without a comma, "1.250" is thousands, "1250.5" decimal.
  const normalized = trimmed.includes(',')
    ? trimmed.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(trimmed)
      ? trimmed.replace(/\./g, '')
      : trimmed;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Math.round(Number(normalized) * 100);
}

export const formatLira = (minor: number) =>
  (minor / 100).toLocaleString('tr-TR', { minimumFractionDigits: minor % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 });
