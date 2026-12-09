import type { OutboxHandler } from '@/infrastructure/outbox/outbox';
import { bookingOutboxHandlers } from '@/modules/reservations';

/**
 * Outbox event handlers by event type (ADR-0005). Each must tolerate being called more than once.
 * Bookings (S9): realtime refresh notifications and emails to the other party of agency bookings.
 */
export const outboxHandlers: Record<string, OutboxHandler> = { ...bookingOutboxHandlers };
