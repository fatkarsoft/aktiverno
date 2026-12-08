import { json, readQuery } from '@/infrastructure/http/json-body';
import { idParam, uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { agencySessionAvailability, availabilityRangeSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET …/providers/{providerId}/activities/{id}/availability/sessions?from&to — open times and remaining places (agencies). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({
    data: await agencySessionAvailability(
      ctx,
      idParam(params, 'providerId'),
      uuidParam(params),
      readQuery(request, availabilityRangeSchema),
    ),
  });
});
