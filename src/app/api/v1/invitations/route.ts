import { json, readJson } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { inviteMember, inviteMemberSchema, listInvitations } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** GET /api/v1/invitations — pending invitations of the active organization (`member:invite`). */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json({ data: await listInvitations(ctx) });
});

/** POST /api/v1/invitations — invite by email with a role (`member:invite`); the email is sent by the worker. */
export const POST = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  const input = await readJson(request, inviteMemberSchema);
  return json(await inviteMember(ctx, input), { status: 201 });
});
