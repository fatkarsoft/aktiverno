import type { Role } from './permissions';

/**
 * Membership rules (FR-ORG-04/05, BR-ROL-03). Framework-independent; use cases supply the current facts.
 * - Only owners may grant, change or revoke the owner role (managers cannot escalate or remove owners).
 * - An organization always keeps at least one owner.
 */
export type MembershipViolation = 'OWNER_ROLE_RESERVED' | 'LAST_OWNER';

export function checkRoleChange(input: {
  actorRoles: readonly Role[];
  targetCurrentRole: Role | null; // null = new member (invitation)
  targetNewRole: Role | null; // null = removal
  ownerCount: number;
}): MembershipViolation | null {
  const actorIsOwner = input.actorRoles.includes('owner');
  const touchesOwner = input.targetCurrentRole === 'owner' || input.targetNewRole === 'owner';
  if (touchesOwner && !actorIsOwner) return 'OWNER_ROLE_RESERVED';
  const losesOwner = input.targetCurrentRole === 'owner' && input.targetNewRole !== 'owner';
  if (losesOwner && input.ownerCount <= 1) return 'LAST_OWNER';
  return null;
}

/** Invitation e-mails are compared case-insensitively. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();
