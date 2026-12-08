import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { getPrices, pricesSchema, replacePrices } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/activities/{id}/prices — the price table (TRY minor units) and categories still without a default. */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getPrices(ctx, uuidParam(params)));
});

/** PUT /api/v1/activities/{id}/prices — replace the price table (`pricing:manage`). */
export const PUT = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await replacePrices(ctx, uuidParam(params), await readJson(request, pricesSchema)));
});
