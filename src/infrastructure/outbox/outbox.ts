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

/** Dispatch one batch of due events. Returns how many were processed, retried and failed. */
export async function dispatchOutbox(
  handlers: Readonly<Record<string, OutboxHandler>>,
  options: { batchSize?: number } = {},
) {
  const result = { processed: 0, retried: 0, failed: 0 };
  await inTransaction(async (tx) => {
    const due = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT id FROM outbox_event
      WHERE status = 'PENDING' AND next_attempt_at <= now()
      ORDER BY next_attempt_at, id
      LIMIT ${options.batchSize ?? 20}
      FOR UPDATE SKIP LOCKED`);
    if (due.length === 0) return;
    const events = await tx.outboxEvent.findMany({
      where: { id: { in: due.map((row) => row.id) } },
      orderBy: { id: 'asc' },
    });
    for (const event of events) {
      const handler = handlers[event.type];
      const attempts = event.attempts + 1;
      try {
        if (!handler) throw new Error(`No handler for ${event.type}`);
        await handler({ ...event, attempts });
        await tx.outboxEvent.update({
          where: { id: event.id },
          data: { status: 'PROCESSED', attempts, processedAt: new Date(), lastError: null },
        });
        result.processed += 1;
      } catch (error) {
        const failed = !handler || attempts >= MAX_ATTEMPTS;
        await tx.outboxEvent.update({
          where: { id: event.id },
          data: {
            status: failed ? 'FAILED' : 'PENDING',
            attempts,
            lastError: describe(error),
            nextAttemptAt: new Date(Date.now() + retryDelayMs(attempts)),
          },
        });
        logger.warn(
          { event: 'outbox.handler_failed', outboxId: event.id, type: event.type, attempts, failed, err: error },
          'outbox handler failed',
        );
        if (failed) result.failed += 1;
        else result.retried += 1;
      }
    }
  });
  return result;
}

/** Number of events still waiting (monitoring, tests). */
export const pendingOutboxCount = () => db().outboxEvent.count({ where: { status: 'PENDING' } });
