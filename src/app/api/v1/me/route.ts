import { json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { listMemberships, resolveOrganizationContext } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/me — the signed-in user, memberships, active organization and effective permissions. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const [memberships, active] = await Promise.all([listMemberships(ctx.user.id), resolveOrganizationContext(ctx)]);
  return json({
    user: ctx.user,
    memberships,
    activeOrganizationId: active?.organization.organizationId ?? null,
    permissions: active?.permissions ?? [],
  });
});
