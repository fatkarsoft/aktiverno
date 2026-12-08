import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, MAX_PAGE_LIMIT, pageQuerySchema, toPage } from './pagination';

describe('pagination', () => {
  it('applies defaults and limits', () => {
    expect(pageQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(pageQuerySchema.parse({ limit: '10' }).limit).toBe(10);
    expect(pageQuerySchema.safeParse({ limit: MAX_PAGE_LIMIT + 1 }).success).toBe(false);
    expect(pageQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
    expect(pageQuerySchema.parse({ limit: '5', cursor: 'abc' })).toEqual({ limit: 5, cursor: 'abc' });
  });

  it('rejects unknown query keys', () => {
    expect(pageQuerySchema.safeParse({ limti: '10' }).success).toBe(false);
  });

  it('builds a page from limit + 1 rows', () => {
    const page = toPage([1, 2, 3], 2, (n) => encodeCursor({ id: n }));
    expect(page.data).toEqual([1, 2]);
    expect(page.page.hasMore).toBe(true);
    expect(decodeCursor(page.page.nextCursor!)).toEqual({ id: 2 });
    expect(toPage([1], 2, String).page).toEqual({ nextCursor: null, hasMore: false });
  });

  it('rejects malformed cursors', () => {
    expect(decodeCursor('not base64 json')).toBeNull();
    expect(decodeCursor(Buffer.from('[1]').toString('base64url'))).toBeNull();
  });
});
