import type { Membership } from './types';

/**
 * Tabs of the signed-in app (SPR-015-T009). Everyone gets the start page, bookings and the menu. The centre "+" opens
 * a new booking (providers, `booking:create`) or a new booking request (agencies, also `availability:read`). Providers
 * decide requests under Approvals; agencies browse providers.
 */
export function workspaceTabs(kind: Membership['kind'], permissions: readonly string[]) {
  const provider = kind === 'PROVIDER';
  return {
    newBooking: permissions.includes('booking:create') && (provider || permissions.includes('availability:read')),
    approvals: provider && (permissions.includes('booking:update') || permissions.includes('booking:cancel')),
    providers: !provider && permissions.includes('availability:read'),
  };
}
