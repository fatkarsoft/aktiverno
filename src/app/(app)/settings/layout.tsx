import type { ReactNode } from 'react';
import { SettingsTabs } from '@/features/organizations/settings-tabs';
import { requireWorkspace } from '@/features/organizations/workspace';

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { active } = await requireWorkspace();
  return (
    <div className="flex flex-col gap-6">
      <SettingsTabs isProvider={active.organization.kind === 'PROVIDER'} />
      {children}
    </div>
  );
}
