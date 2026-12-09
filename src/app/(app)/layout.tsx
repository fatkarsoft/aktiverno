import type { ReactNode } from 'react';
import { requireWorkspace } from '@/features/organizations/workspace';
import { RealtimeRefresher } from '@/features/realtime/realtime-refresher';
import { AppHeader } from '@/features/shell/app-header';

/**
 * Organization workspace. Requires a session (→ /sign-in) and an organization (platform admins → /admin, others →
 * /no-organization).
 * The API enforces access independently; this only shapes navigation.
 */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, memberships, active } = await requireWorkspace();
  return (
    <div className="flex min-h-dvh flex-col bg-secondary_subtle">
      <AppHeader
        user={{ name: user.name, email: user.email }}
        workspace={{
          organizations: memberships.map(({ organizationId, name }) => ({ organizationId, name })),
          activeOrganizationId: active.organization.organizationId,
          isProvider: active.organization.kind === 'PROVIDER',
        }}
        isPlatformAdmin={user.isPlatformAdmin}
      />
      <RealtimeRefresher organizationId={active.organization.organizationId} />
      <main className="mx-auto w-full max-w-container flex-1 px-4 py-8 md:px-8">{children}</main>
    </div>
  );
}
