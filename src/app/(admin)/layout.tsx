import type { ReactNode } from 'react';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { AppShell } from '@/features/shell/app-shell';

/** Aktiverno platform administration (ADR-0012). Only platform admins; the API checks again on every call. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const ctx = await requirePlatformAdminPage();
  return (
    <AppShell user={{ name: ctx.user.name, email: ctx.user.email }} isPlatformAdmin>
      {children}
    </AppShell>
  );
}
