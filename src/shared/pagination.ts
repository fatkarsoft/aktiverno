import { z } from 'zod';

/** Cursor pagination (docs/API_CONTRACT.md §1): `?limit=50&cursor=…` → `{ data, page: { nextCursor, hasMore } }`. */
export const MAX_PAGE_LIMIT = 100;
export const DEFAULT_PAGE_LIMIT = 50;

// Unknown query keys are rejected (docs/API_CONTRACT.md §1), so `?limti=10` is an error, not the default limit.
export const pageQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(DEFAULT_PAGE_LIMIT),
  cursor: z.string().min(1).max(512).optional(),
});

export type PageQuery = z.infer<typeof pageQuerySchema>;

export type Page<T> = {
  data: T[];
  page: { nextCursor: string | null; hasMore: boolean };
};

/**
 * Build a page from `limit + 1` fetched rows: the extra row only signals that more data exists.
 * `cursorOf` turns the last returned row into an opaque cursor.
 */
export function toPage<T>(rows: readonly T[], limit: number, cursorOf: (row: T) => string): Page<T> {
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit);
  const last = data.at(-1);
  return { data, page: { nextCursor: hasMore && last !== undefined ? cursorOf(last) : null, hasMore } };
}

export const encodeCursor = (value: Record<string, string | number>): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

export function decodeCursor(cursor: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
