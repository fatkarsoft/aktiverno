import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { listAgencyPrices, setAgencyPrice, setAgencyPriceSchema } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/agency-prices — the provider's price definitions per agency and activity (`activity:read`, FR-PRC-05). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listAgencyPrices(ctx) });
});

/** PUT /api/v1/agency-prices — set the price per resource for an agency on an activity (`pricing:manage`). */
export const PUT = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await setAgencyPrice(ctx, await readJson(request, setAgencyPriceSchema)));
});
