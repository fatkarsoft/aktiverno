import { json } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getBookingHistory } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/bookings/{id}/history — what happened to the booking, from the caller's audit log (`booking:read`). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await getBookingHistory(ctx, uuidParam(params)) });
});
