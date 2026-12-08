import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { addMember, addMemberSchema, listMembers } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/members — members of the active organization (any member). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listMembers(ctx) });
});

/** POST /api/v1/members — add a person `{ name, email, role }` (`member:invite`); returns a set-password link. */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, addMemberSchema);
  return json(await addMember(ctx, input), { status: 201 });
});
