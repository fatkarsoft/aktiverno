import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { BookingSettingsForm } from '@/features/activities/booking-settings-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { getCatalogSettings } from '@/modules/catalog';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities.settings'))('title') };
}

export default async function BookingSettingsPage() {
  const t = await getTranslations('activities.settings');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const settings = await getCatalogSettings(active);
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('subtitle')}</p>
      </div>
      <BookingSettingsForm
        key={active.organization.organizationId}
        organizationId={active.organization.organizationId}
        initial={settings}
        canManage={active.permissions.includes('activity:manage')}
      />
    </div>
  );
}
