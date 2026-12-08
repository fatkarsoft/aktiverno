import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { updateSession, updateSessionSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PATCH /api/v1/sessions/{id} — close, reopen or cancel a future session, or change its cap (`schedule:manage`). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await updateSession(ctx, uuidParam(params), await readJson(request, updateSessionSchema)));
});
