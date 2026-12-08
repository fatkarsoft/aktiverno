import type { TransactionClient } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';

/**
 * One audit entry (DATABASE_DESIGN.md `audit_log`, SECURITY.md §6). Written in the caller's transaction so the entry
 * exists exactly when the change does. `changes` must not contain secrets and only minimal personal data.
 */
export type AuditEntry = {
  actor: { type: 'USER' | 'SYSTEM' | 'PLATFORM_ADMIN'; userId?: string };
  organizationId?: string;
  action: string;
  target: { type: string; id: string };
  changes?: Record<string, unknown>;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
};

export async function recordAudit(tx: TransactionClient, entry: AuditEntry): Promise<void> {
  await tx.auditLog.create({
    data: {
      id: uuidv7(),
      actorType: entry.actor.type,
      actorUserId: entry.actor.userId ?? null,
      organizationId: entry.organizationId ?? null,
      action: entry.action,
      targetType: entry.target.type,
      targetId: entry.target.id,
      changes: entry.changes ? (JSON.parse(JSON.stringify(entry.changes)) as object) : undefined,
      requestId: entry.requestId,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent?.slice(0, 512) ?? null,
    },
  });
}
