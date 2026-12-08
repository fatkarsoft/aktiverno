import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { quoteBooking, quoteSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/bookings/quote — price and feasibility of a booking now, without booking (`booking:create`). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await quoteBooking(ctx, await readJson(request, quoteSchema)));
});
