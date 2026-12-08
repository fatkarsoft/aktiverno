import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { createUnit, createUnitSchema, listUnits } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/resource-pools/{id}/units — units of a pool. */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listUnits(ctx, uuidParam(params)) });
});

/** POST /api/v1/resource-pools/{id}/units — add a unit (pool must track units; quantity +1). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createUnit(ctx, uuidParam(params), await readJson(request, createUnitSchema)), { status: 201 });
});
