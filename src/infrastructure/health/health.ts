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

/** Default upper bound for each probe; readiness must answer even if a dependency stalls. */
export const PROBE_TIMEOUT_MS = 3000;

/** Run a probe with a deadline; failures and timeouts yield the fallback. */
async function safely<T>(probe: () => Promise<T>, fallback: T, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), timeoutMs);
  });
  try {
    return await Promise.race([probe().catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function checkReadiness(
  probes: ReadinessProbes,
  timeoutMs: number = PROBE_TIMEOUT_MS,
): Promise<ReadinessReport> {
  const [databaseUp, redis] = await Promise.all([
    safely(probes.database, false, timeoutMs),
    probes.redis ? safely(probes.redis, 'down' as const, timeoutMs) : Promise.resolve('not_configured' as const),
  ]);
  const database: ComponentStatus = databaseUp ? 'up' : 'down';
  const status = database === 'down' ? 'not_ready' : redis === 'down' ? 'degraded' : 'ready';
  return { status, checks: { database, redis } };
}

/** Readiness HTTP status: only a missing database makes the instance unready. */
export const readinessHttpStatus = (report: ReadinessReport): number => (report.status === 'not_ready' ? 503 : 200);
