import type { z } from 'zod';
import { inTransaction } from '@/infrastructure/database/client';
import { recordAudit } from '@/modules/audit';
import type { AuthenticatedContext } from '@/modules/identity';
import { authorizeSupport, type SupportContext } from '@/modules/organizations';
import { bookingHistoryIn, type BookingHistoryEntry } from './booking-lifecycle';
import { bookingListSchema, listBookingsIn, readOne, type BookingPage, type BookingView } from './bookings';

/**
 * Bookings read by a platform admin under support access (Q-13, SPR-011-T003): read-only, scoped exactly like the
 * organization's own view, and every read audited on that organization with the support access id.
 */

const auditRead = (ctx: SupportContext, action: string, target: { type: string; id: string }, extra?: object) =>
  inTransaction((tx) =>
    recordAudit(tx, {
      actor: { type: 'PLATFORM_ADMIN', userId: ctx.user.id },
      organizationId: ctx.organization.organizationId,
      action,
      target,
      changes: { supportAccessId: ctx.supportAccessId, ...extra },
      requestId: ctx.requestId,
      ip: ctx.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: ctx.headers.get('user-agent'),
    }),
  );

export async function supportListBookings(
  ctx: AuthenticatedContext,
  organizationId: string,
  query: z.input<typeof bookingListSchema>,
): Promise<BookingPage> {
  const supportCtx = await authorizeSupport(ctx, organizationId);
  const page = await listBookingsIn(supportCtx, query);
  await auditRead(supportCtx, 'support.bookings_viewed', { type: 'booking', id: '*' }, { count: page.data.length });
  return page;
}

export async function supportGetBooking(
  ctx: AuthenticatedContext,
  organizationId: string,
  bookingId: string,
): Promise<{ booking: BookingView; history: BookingHistoryEntry[] }> {
  const supportCtx = await authorizeSupport(ctx, organizationId);
  const booking = await readOne(supportCtx, bookingId);
  const history = await bookingHistoryIn(supportCtx, bookingId);
  await auditRead(supportCtx, 'support.booking_viewed', { type: 'booking', id: bookingId });
  return { booking, history };
}
