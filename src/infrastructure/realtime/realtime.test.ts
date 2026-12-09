import { afterEach, describe, expect, it, vi } from 'vitest';
import { channels, pubbPublisher } from './realtime';

describe('realtime publisher (ADR-0010)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('publishes to all channels at once with the idempotency key and the secret as bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await pubbPublisher({ appId: 'app1', secret: 's3cret', apiHost: 'https://api.example.test' }).publish(
      [channels.organization('o1'), channels.availability('o1')],
      'availability.changed',
      { activityId: 'a1' },
      'evt-1:availability',
    );
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('https://api.example.test/api/apps/app1/events');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer s3cret');
    expect(headers['idempotency-key']).toBe('evt-1:availability');
    expect(JSON.parse(init.body as string)).toEqual({
      channel: ['private-org-o1', 'private-availability-o1'],
      name: 'availability.changed',
      data: { activityId: 'a1' },
    });
  });

  it('fails (so the outbox retries) without leaking the response body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('secret details', { status: 500 })));
    const error = await pubbPublisher({ appId: 'a', secret: 's', apiHost: 'https://x.test' })
      .publish(['private-org-o1'], 'booking.changed', { bookingId: 'b' }, 'k')
      .catch((e: unknown) => e as Error & { code: string });
    expect(error).toMatchObject({ message: 'Realtime publish failed', code: 'HTTP_500' });
  });
});
