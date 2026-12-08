import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { updateUnit, updateUnitSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PATCH /api/v1/resource-units/{id} — rename, retire or reactivate a unit (`resource:manage`). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await updateUnit(ctx, uuidParam(params), await readJson(request, updateUnitSchema));
  return json({ ok: true });
});
