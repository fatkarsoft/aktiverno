import { json } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminIssueUserSetPasswordLink } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/admin/users/{id}/set-password-link — new link for a user without a password (platform admin). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminIssueUserSetPasswordLink(ctx, idParam(params)), { status: 201 });
});
