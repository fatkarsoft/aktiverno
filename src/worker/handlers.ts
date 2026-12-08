import type { OutboxHandler } from '@/infrastructure/outbox/outbox';

/**
 * Outbox event handlers by event type (ADR-0005). Each must tolerate being called more than once.
 * Empty since ADR-0012 removed email invitations; set-password and booking emails will register here.
 */
export const outboxHandlers: Record<string, OutboxHandler> = {};
