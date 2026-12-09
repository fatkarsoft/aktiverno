import type { ReactNode } from 'react';
import { requireWorkspace } from '@/features/organizations/workspace';
import { RealtimeRefresher } from '@/features/realtime/realtime-refresher';
import { AppShell } from '@/features/shell/app-shell';

/**
 * Organization workspace. Requires a session (→ /sign-in) and an organization (platform admins → /admin, others →
 * /no-organization).
 * The API enforces access independently; this only shapes navigation.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, memberships, active } = await requireWorkspace();
  return (
    <AppShell
      user={{ name: user.name, email: user.email }}
      workspace={{
        organizations: memberships.map(({ organizationId, name }) => ({ organizationId, name })),
        activeOrganizationId: active.organization.organizationId,
        isProvider: active.organization.kind === 'PROVIDER',
        canReadBookings: active.permissions.includes('booking:read'),
        canCreateBooking: active.permissions.includes('booking:create'),
        canReadReports: active.permissions.some((p) => p === 'report:read' || p === 'report:read-own'),
      }}
      isPlatformAdmin={user.isPlatformAdmin}
    >
      <RealtimeRefresher organizationId={active.organization.organizationId} />
      {children}
    </AppShell>
  );
}
