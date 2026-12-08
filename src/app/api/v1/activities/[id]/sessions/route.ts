import { json, readJson, readQuery } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { createSession, createSessionSchema, listSessions, sessionRangeSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/sessions?from=YYYY-MM-DD&to=YYYY-MM-DD — sessions starting on those days (≤ 62 days). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listSessions(ctx, uuidParam(params), readQuery(request, sessionRangeSchema)) });
});

/** POST /api/v1/activities/{id}/sessions — add a stand-alone session (`schedule:manage`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createSession(ctx, uuidParam(params), await readJson(request, createSessionSchema)), {
    status: 201,
  });
});
