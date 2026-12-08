import { describe, expect, it } from 'vitest';
import { GET } from './route';

describe('GET /api/health/live', () => {
  it('returns 200 {status: ok} without caching', async () => {
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'ok' });
  });
});
