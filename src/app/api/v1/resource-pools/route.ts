import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { createPool, createPoolSchema, listPools } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/resource-pools — resource pools of the active (operator) organization; `?archived=true` includes archived. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const includeArchived = new URL(request.url).searchParams.get('archived') === 'true';
  return json({ data: await listPools(ctx, { includeArchived }) });
});

/** POST /api/v1/resource-pools — create a pool (`resource:manage`). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createPool(ctx, await readJson(request, createPoolSchema)), { status: 201 });
});
