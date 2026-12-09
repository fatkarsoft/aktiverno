import { json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { listBookingParties } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/bookings/parties — filter options (`booking:read`, S10): for providers the agencies they have bookings
 * from, for agencies the providers they booked with.
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listBookingParties(ctx) });
});
