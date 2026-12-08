import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { resetServerEnvForTests } from '@/config/env';
import { db, inTransaction } from '@/infrastructure/database/client';
import { stubServerEnv } from './auth-helpers';

/** Readiness endpoint and Prisma client against the real test database (SPR-001-T004/T006). */
describe('GET /api/health/ready', () => {
  beforeAll(() => {
    stubServerEnv(inject('databaseUrl'));
    vi.stubEnv('REDIS_URL', '');
    resetServerEnvForTests();
  });

  afterAll(async () => {
    await db().$disconnect();
    vi.unstubAllEnvs();
    resetServerEnvForTests();
  });

  it('is ready when PostgreSQL answers and Redis is not configured', async () => {
    const { GET } = await import('@/app/api/health/ready/route');
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready', checks: { database: 'up', redis: 'not_configured' } });
  });

  it('is degraded but still 200 when Redis is unreachable', async () => {
    vi.stubEnv('REDIS_URL', 'redis://127.0.0.1:1');
    const { GET } = await import('@/app/api/health/ready/route');
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'degraded', checks: { database: 'up', redis: 'down' } });
    vi.stubEnv('REDIS_URL', '');
  });

  it('runs work in a READ COMMITTED transaction', async () => {
    const level = await inTransaction(async (tx) => {
      const rows = await tx.$queryRaw<{ transaction_isolation: string }[]>`SHOW transaction_isolation`;
      return rows[0]?.transaction_isolation;
    });
    expect(level).toBe('read committed');
  });
});
