import { json, readJson } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminGetUser, adminSetUserBlocked, adminUpdateUserSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/admin/users/{id} — one account with memberships and session activity (platform admin). */
export const GET = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminGetUser(ctx, idParam(params)));
});

/** PATCH /api/v1/admin/users/{id} — `{ blocked }`: block (sessions end, sign-in refused) or unblock (platform admin). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { blocked } = await readJson(request, adminUpdateUserSchema);
  return json(await adminSetUserBlocked(ctx, idParam(params), blocked));
});
