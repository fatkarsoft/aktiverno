import { json, readQuery } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { rentalAvailability, rentalQuerySchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/availability/rental?start&end — what can be rented in a time range (FR-AVL-01). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await rentalAvailability(ctx, uuidParam(params), readQuery(request, rentalQuerySchema)));
});
