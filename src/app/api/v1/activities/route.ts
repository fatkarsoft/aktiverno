import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { createActivity, createActivitySchema, listActivities } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities — activities of the active (operator) organization. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listActivities(ctx) });
});

/** POST /api/v1/activities — create a DRAFT activity (`activity:manage`). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createActivity(ctx, await readJson(request, createActivitySchema)), { status: 201 });
});
