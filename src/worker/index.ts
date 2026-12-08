import { db } from '@/infrastructure/database/client';
import { logger } from '@/infrastructure/logging/logger';
import { dispatchOutbox } from '@/infrastructure/outbox/outbox';
import { expireHeldBookings, rollSessionsForward } from '@/modules/reservations';
import { outboxHandlers } from './handlers';

/**
 * Background worker (ADR-0006): a separate Node.js process from the same image, polling PostgreSQL.
 * Run: `pnpm worker` (development) or `node worker.mjs` in the image. Several instances may run (SKIP LOCKED).
 * SIGTERM/SIGINT: finish the current batch, then exit.
 */
const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 2000);
/** Scheduled jobs: generate sessions as days pass (SPR-005-T001). Several workers may run it; it is idempotent. */
const ROLL_SESSIONS_MS = 60 * 60 * 1000;
let stopping = false;
/** Agency booking holds (BR-BKG-03, SPR-007): lapsed holds are cancelled within about a minute. */
const EXPIRE_HOLDS_MS = 60 * 1000;
const EXPIRE_HOLDS_BATCH = 100;
const EXPIRE_HOLDS_MAX_BATCHES = 50;
let lastSessionRoll = 0;
let lastHoldExpiry = 0;

async function runScheduledJobs() {
  if (Date.now() - lastHoldExpiry >= EXPIRE_HOLDS_MS) {
    lastHoldExpiry = Date.now();
    // Drain the backlog in short transactions (100 per batch); stop at a bound so other jobs still get their turn.
    let total = 0;
    for (let batch = 0; batch < EXPIRE_HOLDS_MAX_BATCHES && !stopping; batch++) {
      const { expired } = await expireHeldBookings(EXPIRE_HOLDS_BATCH);
      total += expired;
      if (expired < EXPIRE_HOLDS_BATCH) break;
    }
    if (total > 0) logger.info({ event: 'bookings.holds_expired', expired: total }, 'pending bookings expired');
  }
  if (Date.now() - lastSessionRoll < ROLL_SESSIONS_MS) return;
  lastSessionRoll = Date.now();
  const result = await rollSessionsForward();
  if (result.created > 0) logger.info({ event: 'sessions.rolled', ...result }, 'sessions generated');
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const once = process.argv.includes('--once');
  logger.info({ event: 'worker.started', pollMs: POLL_MS, once }, 'worker started');
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.on(signal, () => {
      stopping = true;
      logger.info({ event: 'worker.stopping', signal }, 'worker stopping');
    });
  }
  while (!stopping) {
    try {
      await runScheduledJobs();
      const result = await dispatchOutbox(outboxHandlers);
      if (result.processed + result.retried + result.failed > 0)
        logger.info({ event: 'worker.batch', ...result }, 'outbox batch');
      if (once) break;
      // Drain quickly while there is work; otherwise wait for the poll interval.
      if (result.processed + result.retried + result.failed === 0) await sleep(POLL_MS);
    } catch (error) {
      logger.error({ event: 'worker.error', err: error }, 'worker batch failed');
      if (once) process.exitCode = 1;
      await sleep(POLL_MS);
      if (once) break;
    }
  }
  await db().$disconnect();
  logger.info({ event: 'worker.stopped' }, 'worker stopped');
}

void main();
