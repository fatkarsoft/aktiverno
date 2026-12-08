import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { deleteSchedule, scheduleSchema, updateSchedule } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PUT /api/v1/schedules/{id} — replace a plan; future sessions without bookings follow it (`schedule:manage`). */
export const PUT = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await updateSchedule(ctx, uuidParam(params), await readJson(request, scheduleSchema)));
});

/** DELETE /api/v1/schedules/{id} — remove a plan and its future open sessions without bookings (`schedule:manage`). */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await deleteSchedule(ctx, uuidParam(params)));
});
