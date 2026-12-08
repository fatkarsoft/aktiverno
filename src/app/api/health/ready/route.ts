import { serverEnv } from '@/config/env';
import { pingRedis } from '@/infrastructure/cache/redis-ping';
import { db } from '@/infrastructure/database/client';
import { checkReadiness, readinessHttpStatus } from '@/infrastructure/health/health';
import { logger } from '@/infrastructure/logging/logger';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Readiness: PostgreSQL must answer; Redis only degrades the status. */
export async function GET(): Promise<Response> {
  const redisUrl = process.env.REDIS_URL || undefined;
  const report = await checkReadiness({
    database: async () => {
      serverEnv();
      await db().$queryRaw`SELECT 1`;
      return true;
    },
    redis: redisUrl ? () => pingRedis(redisUrl) : undefined,
  });
  if (report.status !== 'ready') logger.warn({ event: 'health.ready', ...report }, 'readiness degraded');
  return Response.json(report, { status: readinessHttpStatus(report), headers: { 'cache-control': 'no-store' } });
}
