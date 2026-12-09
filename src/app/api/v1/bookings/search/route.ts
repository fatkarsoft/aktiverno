import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { bookingSearchSchema, searchBookings } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/bookings/search?q= — quick search by booking number or guest name, at most 8 (`booking:read`). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await searchBookings(ctx, readQuery(request, bookingSearchSchema)) });
});
