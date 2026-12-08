import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getPool, updatePool, updatePoolSchema } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/resource-pools/{id} — pool with units and upcoming unavailability. */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getPool(ctx, uuidParam(params)));
});

/** PATCH /api/v1/resource-pools/{id} — rename, change quantity (not below unavailability), archive (`resource:manage`). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, updatePoolSchema);
  await updatePool(ctx, uuidParam(params), input);
  return json(await getPool(ctx, uuidParam(params)));
});
