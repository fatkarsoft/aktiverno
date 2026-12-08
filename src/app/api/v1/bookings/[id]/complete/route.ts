import { json } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { markBookingOutcome } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/bookings/{id}/complete — staff mark a started booking as completed (`booking:complete`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await markBookingOutcome(ctx, uuidParam(params), 'COMPLETED'));
});
