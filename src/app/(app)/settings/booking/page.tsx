import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { InfoPanel, SideLayout } from '@/features/shared/side-layout';
import { BookingSettingsForm } from '@/features/activities/booking-settings-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { getCatalogSettings } from '@/modules/catalog';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities.settings'))('title') };
}

export default async function BookingSettingsPage() {
  const t = await getTranslations('activities.settings');
  const th = await getTranslations('help');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const settings = await getCatalogSettings(active);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold text-primary">{t('title')}</h1>
        <p className="text-sm text-tertiary">{t('subtitle')}</p>
      </div>
      <SideLayout
        aside={
          <InfoPanel
            title={th('title')}
            items={[
              { term: th('booking.cutoff'), description: th('booking.cutoffDesc') },
              { term: th('booking.cancel'), description: th('booking.cancelDesc') },
              { term: th('booking.policy'), description: th('booking.policyDesc') },
              { term: th('booking.override'), description: th('booking.overrideDesc') },
            ]}
          />
        }
      >
        <BookingSettingsForm
          key={active.organization.organizationId}
          organizationId={active.organization.organizationId}
          initial={settings}
          canManage={active.permissions.includes('activity:manage')}
        />
      </SideLayout>
    </div>
  );
}
