import { json, readQuery } from '@/infrastructure/http/json-body';
import { idParam, uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { agencySlotAvailability, slotDaySchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET …/providers/{providerId}/activities/{id}/availability/slots?date — the day's bookable start times (agencies). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({
    data: await agencySlotAvailability(
      ctx,
      idParam(params, 'providerId'),
      uuidParam(params),
      readQuery(request, slotDaySchema),
    ),
  });
});
