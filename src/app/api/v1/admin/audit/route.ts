import { json, readQuery } from '@/infrastructure/http/json-body';
import { route } from '@/infrastructure/http/route';
import { authenticate } from '@/modules/identity';
import { adminAuditQuerySchema, adminSearchAudit } from '@/modules/organizations';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/v1/admin/audit?[organizationId][&actorUserId][&actorType][&action][&targetType][&targetId][&from][&to]
 * [&cursor][&limit] — the audit log, newest first (platform admin; the read is audited). `{ data, nextCursor }`.
 */
export const GET = route(async (request, { requestId }) => {
  const ctx = await authenticate(request, { requestId });
  return json(await adminSearchAudit(ctx, readQuery(request, adminAuditQuerySchema)));
});
