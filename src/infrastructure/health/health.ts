/**
 * Readiness evaluation (docs/DEPLOYMENT.md §5). PostgreSQL is required; Redis is optional and only
 * degrades readiness, because the reservation system must stay consistent without Redis.
 */
export type ComponentStatus = 'up' | 'down' | 'not_configured' | 'unsupported';

export type ReadinessReport = {
  status: 'ready' | 'degraded' | 'not_ready';
  checks: { database: ComponentStatus; redis: ComponentStatus };
};

export type ReadinessProbes = {
  database: () => Promise<boolean>;
  redis?: () => Promise<'up' | 'down' | 'unsupported'>;
};

async function safely<T>(probe: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await probe();
  } catch {
    return fallback;
  }
}

export async function checkReadiness(probes: ReadinessProbes): Promise<ReadinessReport> {
  const [databaseUp, redis] = await Promise.all([
    safely(probes.database, false),
    probes.redis ? safely(probes.redis, 'down' as const) : Promise.resolve('not_configured' as const),
  ]);
  const database: ComponentStatus = databaseUp ? 'up' : 'down';
  const status = database === 'down' ? 'not_ready' : redis === 'down' ? 'degraded' : 'ready';
  return { status, checks: { database, redis } };
}

/** Readiness HTTP status: only a missing database makes the instance unready. */
export const readinessHttpStatus = (report: ReadinessReport): number => (report.status === 'not_ready' ? 503 : 200);
