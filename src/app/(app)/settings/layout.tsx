import type { ReactNode } from 'react';
import { SettingsTabs } from '@/features/organizations/settings-tabs';

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <SettingsTabs />
      {children}
    </div>
  );
}
