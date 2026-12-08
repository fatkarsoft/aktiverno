import { json, readQuery } from '@/infrastructure/http/json-body';
import { idParam, uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { agencyRentalAvailability, rentalQuerySchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET …/providers/{providerId}/activities/{id}/availability/rental?start&end — whether a range can be rented (agencies). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(
    await agencyRentalAvailability(
      ctx,
      idParam(params, 'providerId'),
      uuidParam(params),
      readQuery(request, rentalQuerySchema),
    ),
  );
});
