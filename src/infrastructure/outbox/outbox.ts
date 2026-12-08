import { Prisma } from '@/generated/prisma/client';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { logger } from '@/infrastructure/logging/logger';
import { uuidv7 } from '@/shared/ids';

/**
 * Transactional outbox (ADR-0005). `enqueueEvent` runs inside the business transaction; `dispatchOutbox` (worker,
 * ADR-0006) claims due events with `FOR UPDATE SKIP LOCKED`, so several workers can run safely. Delivery is
 * at-least-once: handlers must tolerate repeats. Payloads carry IDs only; handlers re-read current state.
 */
export type OutboxEventInput = {
  type: string;
  typeVersion?: number;
  organizationId?: string;
  aggregate: { type: string; id: string };
  payload: Record<string, string | number | boolean | null>;
};

export type DispatchedEvent = {
  id: string;
  type: string;
  typeVersion: number;
  organizationId: string | null;
  aggregateId: string;
  payload: Prisma.JsonValue;
  attempts: number;
};

export type OutboxHandler = (event: DispatchedEvent) => Promise<void>;

export const MAX_ATTEMPTS = 10;
/** Exponential backoff: 10 s, 20 s, 40 s … capped at 1 h. */
export const retryDelayMs = (attempts: number) => Math.min(10_000 * 2 ** (attempts - 1), 60 * 60 * 1000);

export async function enqueueEvent(tx: TransactionClient, event: OutboxEventInput): Promise<string> {
  const id = uuidv7();
  await tx.outboxEvent.create({
    data: {
      id,
      type: event.type,
      typeVersion: event.typeVersion ?? 1,
      organizationId: event.organizationId ?? null,
      aggregateType: event.aggregate.type,
      aggregateId: event.aggregate.id,
      payload: event.payload,
    },
  });
  return id;
}

/** Error text stored on the event: class name and code only (provider messages can contain addresses). */
const describe = (error: unknown) => {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return `${error.name}${typeof code === 'string' ? ` (${code})` : ''}`.slice(0, 200);
  }
  return 'UnknownError';
};

/** How long a claimed event stays reserved for its worker; after that another worker may retry it (crash safety). */
export const CLAIM_LEASE_MS = 5 * 60 * 1000;

/**
 * Dispatch one batch of due events. Claiming is a short transaction (rows locked with SKIP LOCKED, attempt counted, lease
 * set); handlers then run outside any transaction, so slow SMTP calls cannot hit the transaction timeout or hold locks.
 * Returns how many were processed, retried and failed.
 */
export async function dispatchOutbox(
  handlers: Readonly<Record<string, OutboxHandler>>,
  options: { batchSize?: number } = {},
) {
  const result = { processed: 0, retried: 0, failed: 0 };
  const claimed = await inTransaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM outbox_event
      WHERE status = 'PENDING' AND next_attempt_at <= now()
      ORDER BY next_attempt_at, id
      LIMIT ${options.batchSize ?? 20}
      FOR UPDATE SKIP LOCKED`);
    if (due.length === 0) return [];
    const ids = due.map((row) => row.id);
    await tx.outboxEvent.updateMany({
      where: { id: { in: ids } },
      data: { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + CLAIM_LEASE_MS) },
    });
    return tx.outboxEvent.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } });
  });

  for (const event of claimed) {
    const handler = handlers[event.type];
    // Only the claim that is still current may record the outcome (a lease that expired was re-claimed elsewhere).
    const current = { id: event.id, status: 'PENDING' as const, attempts: event.attempts };
    try {
      if (!handler) throw new Error(`No handler for ${event.type}`);
      await handler(event);
      await db().outboxEvent.updateMany({
        where: current,
        data: { status: 'PROCESSED', processedAt: new Date(), lastError: null },
      });
      result.processed += 1;
    } catch (error) {
      const failed = !handler || event.attempts >= MAX_ATTEMPTS;
      const lastError = describe(error);
      await db().outboxEvent.updateMany({
        where: current,
        data: {
          status: failed ? 'FAILED' : 'PENDING',
          lastError,
          nextAttemptAt: new Date(Date.now() + retryDelayMs(event.attempts)),
        },
      });
      // Only the error class/code is logged: provider messages can contain recipient addresses.
      logger.warn(
        {
          event: 'outbox.handler_failed',
          outboxId: event.id,
          type: event.type,
          attempts: event.attempts,
          failed,
          error: lastError,
        },
        'outbox handler failed',
      );
      if (failed) result.failed += 1;
      else result.retried += 1;
    }
  }
  return result;
}

/** Number of events still waiting (monitoring, tests). */
export const pendingOutboxCount = () => db().outboxEvent.count({ where: { status: 'PENDING' } });
