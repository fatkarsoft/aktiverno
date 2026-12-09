import { json, readQuery } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { slotAvailability, slotDaySchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/availability/slots?date — the day's start times with free resources (ADR-0015). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await slotAvailability(ctx, uuidParam(params), readQuery(request, slotDaySchema)) });
});
