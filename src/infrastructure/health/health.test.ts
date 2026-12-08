import { describe, expect, it } from 'vitest';
import { checkReadiness, readinessHttpStatus } from './health';

describe('checkReadiness', () => {
  it('is ready when the database is up and Redis is up or not configured', async () => {
    expect(await checkReadiness({ database: async () => true, redis: async () => 'up' })).toEqual({
      status: 'ready',
      checks: { database: 'up', redis: 'up' },
    });
    const withoutRedis = await checkReadiness({ database: async () => true });
    expect(withoutRedis).toEqual({ status: 'ready', checks: { database: 'up', redis: 'not_configured' } });
    expect(readinessHttpStatus(withoutRedis)).toBe(200);
  });

  it('is degraded (still 200) when only Redis is down', async () => {
    const report = await checkReadiness({ database: async () => true, redis: async () => 'down' });
    expect(report.status).toBe('degraded');
    expect(readinessHttpStatus(report)).toBe(200);
  });

  it('bounds probes that never settle', async () => {
    const never = () => new Promise<never>(() => {});
    const started = Date.now();
    const report = await checkReadiness({ database: never, redis: never }, 50);
    expect(report).toEqual({ status: 'not_ready', checks: { database: 'down', redis: 'down' } });
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('is not ready (503) when the database probe fails or throws', async () => {
    const report = await checkReadiness({
      database: async () => {
        throw new Error('ECONNREFUSED');
      },
      redis: async () => {
        throw new Error('boom');
      },
    });
    expect(report).toEqual({ status: 'not_ready', checks: { database: 'down', redis: 'down' } });
    expect(readinessHttpStatus(report)).toBe(503);
  });
});
