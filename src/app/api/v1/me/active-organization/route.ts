import { readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { setActiveOrganization, setActiveOrganizationSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/me/active-organization — switch the session's active organization (membership required). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const { organizationId } = await readJson(request, setActiveOrganizationSchema);
  await setActiveOrganization(ctx, organizationId);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
