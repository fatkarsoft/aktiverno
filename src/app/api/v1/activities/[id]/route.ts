import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { updateActivitySchema } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';
import { editActivity, getActivityDetail } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id} — activity, resource requirements and readiness issues. */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getActivityDetail(ctx, uuidParam(params)));
});

/** PATCH /api/v1/activities/{id} — update fields (`activity:manage`); an active activity must stay sellable. */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await editActivity(ctx, uuidParam(params), await readJson(request, updateActivitySchema)));
});
