import { json } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminRevokeUserSessions } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** DELETE /api/v1/admin/users/{id}/sessions — sign the user out everywhere (platform admin). */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminRevokeUserSessions(ctx, idParam(params)));
});
