import { json, readJson } from '@/infrastructure/http/json-body';
import { idParam } from '@/infrastructure/http/params';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { removeMember, updateMemberRole, updateMemberSchema } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** PATCH /api/v1/members/{id} — change a member's role (`member:update`; owner role reserved to owners). */
export const PATCH = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  const { role } = await readJson(request, updateMemberSchema);
  await updateMemberRole(ctx, idParam(params), role);
  return json({ ok: true });
});

/** DELETE /api/v1/members/{id} — remove a member (`member:remove`) or leave; the last owner stays. */
export const DELETE = route(async (request, { requestId, params }) => {
  const ctx = await authenticate(request, { requestId });
  await removeMember(ctx, idParam(params));
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
});
