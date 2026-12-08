import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { statusSchema } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';
import { changeActivityStatus } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/activities/{id}/status — activate (readiness required), set to draft or archive (`activity:manage`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { status } = await readJson(request, statusSchema);
  return json(await changeActivityStatus(ctx, uuidParam(params), status));
});
