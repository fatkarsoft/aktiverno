import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import {
  adminCreateOrganization,
  adminCreateOrganizationSchema,
  adminListOrganizations,
} from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/admin/organizations — all organizations and agencies (platform admin, ADR-0012). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await adminListOrganizations(ctx) });
});

/** POST /api/v1/admin/organizations — create an organization or agency with its first user (owner). */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, adminCreateOrganizationSchema);
  return json(await adminCreateOrganization(ctx, input), { status: 201 });
});
