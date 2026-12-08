import { json } from '@/infrastructure/http/json-body';
import { idParam, uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getProviderOffer } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/providers/{providerId}/activities/{id} — one activity on sale (agencies). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getProviderOffer(ctx, idParam(params, 'providerId'), uuidParam(params)));
});
