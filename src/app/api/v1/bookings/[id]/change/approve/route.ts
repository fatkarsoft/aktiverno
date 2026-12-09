import { json, readOptionalJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { approveBookingChange, priceSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * POST /api/v1/bookings/{id}/change/approve `[{ unitPriceMinor?, totalMinor? }]` — the provider accepts an agency's
 * change request (`booking:update`). Without a price, a price per resource / per person follows the new count; a
 * booking priced by total needs one (422 PRICE_REQUIRED, ADR-0014).
 */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await approveBookingChange(ctx, uuidParam(params), await readOptionalJson(request, priceSchema)));
});
