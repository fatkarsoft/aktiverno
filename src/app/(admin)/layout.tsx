import type { ReactNode } from 'react';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { AppHeader } from '@/features/shell/app-header';

/** Aktiverno platform administration (ADR-0012). Only platform admins; the API checks again on every call. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const ctx = await requirePlatformAdminPage();
  return (
    <div className="flex min-h-dvh flex-col bg-secondary_subtle">
      <AppHeader user={{ name: ctx.user.name, email: ctx.user.email }} isPlatformAdmin />
      <main className="mx-auto w-full max-w-container flex-1 px-4 py-8 md:px-8">{children}</main>
    </div>
  );
}
