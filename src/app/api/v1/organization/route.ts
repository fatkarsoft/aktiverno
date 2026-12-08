import { readJson, json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { getActiveOrganization, updateActiveOrganization, updateOrganizationSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/organization — active organization profile + the caller's roles and permissions. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await getActiveOrganization(ctx));
});

/** PATCH /api/v1/organization — update the active organization's profile (`organization:update`). */
export const PATCH = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, updateOrganizationSchema);
  return json({ organization: await updateActiveOrganization(ctx, input) });
});
