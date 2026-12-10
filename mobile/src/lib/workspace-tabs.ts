import type { Membership } from './types';

export function workspaceTabs(kind: Membership['kind'], permissions: readonly string[]) {
  const provider = kind === 'PROVIDER';
  return {
    newBooking: provider && permissions.includes('booking:create'),
    approvals: provider && (permissions.includes('booking:update') || permissions.includes('booking:cancel')),
    providers: !provider && permissions.includes('availability:read'),
    requests: !provider && permissions.includes('booking:read'),
  };
}
