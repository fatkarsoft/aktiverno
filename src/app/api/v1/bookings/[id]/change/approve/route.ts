import { json } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { approveBookingChange } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/bookings/{id}/change/approve — the provider accepts an agency's change request (`booking:update`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await approveBookingChange(ctx, uuidParam(params)));
});
