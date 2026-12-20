import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AgencyPrices } from '@/features/activities/agency-prices';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';
import { requireWorkspace } from '@/features/organizations/workspace';
import { InfoPanel, SideLayout } from '@/features/shared/side-layout';
import { listActivities, listAgencyPrices } from '@/modules/catalog';
import { listAgencies } from '@/modules/organizations';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities.prices'))('title') };
}

export default async function AgencyPricesPage() {
  const t = await getTranslations('activities.prices');
  const th = await getTranslations('help');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const [prices, agencies, activities] = await Promise.all([
    listAgencyPrices(active),
    listAgencies(active),
    listActivities(active),
  ]);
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
              { term: th('prices.default'), description: th('prices.defaultDesc') },
              { term: th('prices.confirm'), description: th('prices.confirmDesc') },
            ]}
          />
        }
      >
        <AgencyPrices
          key={active.organization.organizationId}
          organizationId={active.organization.organizationId}
          prices={prices}
          agencies={agencies}
          activities={activities.filter((a) => a.status !== 'ARCHIVED').map((a) => ({ id: a.id, name: a.name }))}
          canManage={active.permissions.includes('pricing:manage')}
        />
      </SideLayout>
    </div>
  );
}
