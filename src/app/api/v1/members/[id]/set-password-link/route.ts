import { json } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { issueMemberSetPasswordLink } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST /api/v1/members/{id}/set-password-link — new link for a member without a password (`member:invite`). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await issueMemberSetPasswordLink(ctx, idParam(params)), { status: 201 });
});
