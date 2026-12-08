import { json, readJson, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { bookingListSchema, createBookingSchema, createDirectBooking, listBookings } from '@/modules/reservations';
import { AppError } from '@/shared/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/bookings?from&to[&status][&activityId][&limit][&cursor] — bookings starting on those days, a page at a
 * time (`booking:read`): a provider's bookings, or an agency's own bookings at any provider. `{ data, nextCursor }`.
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await listBookings(ctx, readQuery(request, bookingListSchema)));
});

/**
 * POST /api/v1/bookings — a confirmed booking entered by the provider's staff (`booking:create`). Optional
 * `Idempotency-Key` header (≤ 100 chars): a retry returns the same booking with 200.
 */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const key = request.headers.get('idempotency-key')?.trim() || undefined;
  if (key && key.length > 100) throw new AppError('VALIDATION_FAILED', 'Idempotency-Key is too long.');
  const { booking, replayed } = await createDirectBooking(ctx, await readJson(request, createBookingSchema), key);
  return json(booking, { status: replayed ? 200 : 201 });
});
