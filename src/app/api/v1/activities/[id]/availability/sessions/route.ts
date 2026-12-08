import { json, readQuery } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { availabilityRangeSchema, sessionAvailability } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/availability/sessions?from&to — remaining capacity per session (FR-AVL-01). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await sessionAvailability(ctx, uuidParam(params), readQuery(request, availabilityRangeSchema)) });
});
