import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { confirmBooking, priceSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/v1/bookings/{id}/confirm `{ unitPriceMinor?, totalMinor? }` — the provider accepts an agency's pending
 * booking at the price it enters now (one of the two is required, ADR-0014; `booking:update`).
 */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await confirmBooking(ctx, uuidParam(params), await readJson(request, priceSchema)));
});
