import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { createSchedule, listSchedules, scheduleSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/schedules — session plans of an activity (any member of the provider). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listSchedules(ctx, uuidParam(params)) });
});

/** POST /api/v1/activities/{id}/schedules — add a plan; its sessions are generated for the horizon (`schedule:manage`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createSchedule(ctx, uuidParam(params), await readJson(request, scheduleSchema)), { status: 201 });
});
