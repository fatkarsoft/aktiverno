import { readJson, json } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { createOrganization, createOrganizationSchema, listMemberships } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/organizations — organizations the user belongs to. */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listMemberships(ctx.user.id) });
});

/** POST /api/v1/organizations — create an organization; the caller becomes Owner and it becomes active (FR-ORG-01). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, createOrganizationSchema);
  return json(await createOrganization(ctx, input), { status: 201 });
});
