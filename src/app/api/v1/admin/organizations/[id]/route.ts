import { json, readJson } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import {
  adminGetOrganization,
  adminSetOrganizationStatus,
  adminUpdateOrganizationSchema,
} from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/admin/organizations/{id} — profile and members (platform admin). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminGetOrganization(ctx, uuidParam(params)));
});

/** PATCH /api/v1/admin/organizations/{id} — suspend or reactivate `{ status }` (platform admin). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { status } = await readJson(request, adminUpdateOrganizationSchema);
  return json(await adminSetOrganizationStatus(ctx, uuidParam(params), status));
});
