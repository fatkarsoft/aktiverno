import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { catalogSettingsSchema, getCatalogSettings, updateCatalogSettings } from '@/modules/catalog';
import { authenticate } from '@/modules/identity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/booking-settings — organization defaults for cut-offs and cancellation policy (Q-05/Q-06). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getCatalogSettings(ctx));
});

/** PUT /api/v1/booking-settings — update the defaults (`activity:manage`: owners and managers). */
export const PUT = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await updateCatalogSettings(ctx, await readJson(request, catalogSettingsSchema)));
});
