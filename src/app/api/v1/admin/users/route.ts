import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminListUsers, adminUserListSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/admin/users?[q][&status][&cursor][&limit] — every account, newest first (platform admin). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminListUsers(ctx, readQuery(request, adminUserListSchema)));
});
