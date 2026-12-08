import type { ReactNode } from 'react';
import { SettingsTabs } from '@/features/organizations/settings-tabs';
import { requireWorkspace } from '@/features/organizations/workspace';

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const { active } = await requireWorkspace();
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <SettingsTabs isOperator={active.organization.capabilities.includes('OPERATOR')} />
      {children}
    </div>
  );
}
