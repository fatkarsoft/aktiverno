import type { Problem } from './api-client';

/** Translation key under `org.team.errors` for a failed team action. */
export function teamErrorKey(
  problem: Problem,
):
  | 'LAST_OWNER'
  | 'OWNER_ROLE_RESERVED'
  | 'ALREADY_MEMBER'
  | 'USER_HAS_ORGANIZATION'
  | 'PASSWORD_ALREADY_SET'
  | 'organizationChanged'
  | 'forbidden'
  | 'validation'
  | 'generic' {
  const reason = (problem as { reason?: unknown }).reason;
  if (
    reason === 'LAST_OWNER' ||
    reason === 'OWNER_ROLE_RESERVED' ||
    reason === 'ALREADY_MEMBER' ||
    reason === 'USER_HAS_ORGANIZATION' ||
    reason === 'PASSWORD_ALREADY_SET'
  )
    return reason;
  if (reason === 'ORGANIZATION_CHANGED') return 'organizationChanged';
  if (problem.status === 403) return 'forbidden';
  if (problem.status === 422) return 'validation';
  return 'generic';
}
