import { json, readJson } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { quoteAgencyBooking, quoteSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/providers/{providerId}/bookings/quote — price and feasibility for an agency, without booking. */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await quoteAgencyBooking(ctx, idParam(params, 'providerId'), await readJson(request, quoteSchema)));
});
