import { describe, expect, it } from 'vitest';
import { AppError } from '@/shared/errors';
import { route } from './route';

describe('route()', () => {
  it('passes one request ID to the handler and echoes it in the response', async () => {
    let seen = '';
    const handler = route(async (_request, { requestId }) => {
      seen = requestId;
      return Response.json({ ok: true });
    });
    const generated = await handler(new Request('http://localhost/api/v1/x'));
    expect(seen).toMatch(/^[0-9a-f-]{36}$/);
    expect(generated.headers.get('x-request-id')).toBe(seen);

    const preserved = await handler(
      new Request('http://localhost/api/v1/x', { headers: { 'x-request-id': 'abc-12345678' } }),
    );
    expect(seen).toBe('abc-12345678');
    expect(preserved.headers.get('x-request-id')).toBe('abc-12345678');
  });

  it('maps thrown errors to problem responses with the same request ID', async () => {
    const handler = route(async () => {
      throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
    });
    const response = await handler(new Request('http://localhost/api/v1/me'));
    const body = await response.json();
    expect(response.status).toBe(401);
    expect(body.requestId).toBe(response.headers.get('x-request-id'));
    expect(body.instance).toBe('/api/v1/me');
  });

  it('hides unexpected errors behind a generic 500', async () => {
    const handler = route(async () => {
      throw new Error('db password=hunter2');
    });
    const response = await handler(new Request('http://localhost/api/v1/me'));
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('hunter2');
  });
});
