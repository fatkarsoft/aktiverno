import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { replaceRequirements, requirementsSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PUT /api/v1/activities/{id}/resource-requirements — replace resource requirements (`activity:manage`). */
export const PUT = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await replaceRequirements(ctx, uuidParam(params), await readJson(request, requirementsSchema)));
});
