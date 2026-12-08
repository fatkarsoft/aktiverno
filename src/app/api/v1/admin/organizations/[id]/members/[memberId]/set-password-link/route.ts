import { json } from '@/infrastructure/http/json-body';
import { uuidParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminIssueSetPasswordLink } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** POST …/members/{memberId}/set-password-link — new link for a member without a password (platform admin). */
export const POST = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminIssueSetPasswordLink(ctx, uuidParam(params), uuidParam(params, 'memberId')), { status: 201 });
});
