import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { isUuid } from '@/shared/ids';
import { authenticate } from '@/modules/identity';
import { createUnavailability, createUnavailabilitySchema, listUnavailability } from '@/modules/reservations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/resource-unavailabilities — current and upcoming windows (`?poolId=`, `?past=true`). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const params = new URL(request.url).searchParams;
  const poolId = params.get('poolId');
  if (poolId !== null && !isUuid(poolId)) return json({ data: [] });
  return json({
    data: await listUnavailability(ctx, {
      poolId: poolId ?? undefined,
      includePast: params.get('past') === 'true',
    }),
  });
});

/** POST /api/v1/resource-unavailabilities — wall times in the organization's time zone (`resource-unavailability:manage`). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await createUnavailability(ctx, await readJson(request, createUnavailabilitySchema)), { status: 201 });
});
