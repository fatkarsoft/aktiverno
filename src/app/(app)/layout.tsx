import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppHeader } from '@/features/shell/app-header';
import { getCurrentUser } from '@/modules/identity';

/** Signed-in workspace. Anonymous visitors are sent to sign-in (the API enforces access independently). */
export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await getCurrentUser(await headers());
  if (!user) redirect('/sign-in');
  return (
    <div className="flex min-h-dvh flex-col bg-secondary_subtle">
      <AppHeader user={{ name: user.name, email: user.email }} />
      <main className="mx-auto w-full max-w-container flex-1 px-4 py-8 md:px-8">{children}</main>
    </div>
  );
}
