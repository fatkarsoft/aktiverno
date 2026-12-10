import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { activityPoolSchema, setActivityPool } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PUT /api/v1/activities/{id}/pool — set or clear the pool the activity sells (`activity:manage`, ADR-0016). */
export const PUT = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await setActivityPool(ctx, uuidParam(params), await readJson(request, activityPoolSchema)));
});
