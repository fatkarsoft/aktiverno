import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { cancelBooking, cancelBookingSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/v1/bookings/{id}/cancel `{ reason }` — releases seats and resources (`booking:cancel`). Agencies cancel only
 * their own bookings: pending until the start, confirmed until the cancellation cut-off.
 */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { reason } = await readJson(request, cancelBookingSchema);
  return json(await cancelBooking(ctx, uuidParam(params), reason));
});
