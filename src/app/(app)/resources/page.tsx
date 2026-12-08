import { Truck01 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { requireWorkspace } from '@/features/organizations/workspace';
import { CreatePoolForm } from '@/features/resources/create-pool-form';
import { listPools } from '@/modules/reservations';
import { Badge } from '@/ui/components/base/badges/badges';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('resources'))('title') };
}

export default async function ResourcesPage() {
  const t = await getTranslations('resources');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const pools = await listPools(active, { includeArchived: true });
  const canManage = active.permissions.includes('resource:manage');
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{t('subtitle')}</p>
      </div>
      {pools.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-secondary bg-primary px-6 py-10 text-center shadow-xs">
          <FeaturedIcon icon={Truck01} color="gray" theme="modern" size="lg" />
          <p className="text-md font-semibold text-primary">{t('empty')}</p>
          <p className="text-sm text-tertiary">{t('emptyHint')}</p>
        </section>
      ) : (
        <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
          {pools.map((pool) => (
            <li key={pool.id}>
              <Link
                href={`/resources/${pool.id}`}
                className="flex flex-col gap-2 px-4 py-4 transition hover:bg-primary_hover sm:flex-row sm:items-center sm:justify-between md:px-6"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-2 truncate text-sm font-semibold text-primary">
                    {pool.name}
                    {pool.archived && (
                      <Badge color="gray" size="sm">
                        {t('archived')}
                      </Badge>
                    )}
                  </span>
                  <span className="text-sm text-tertiary">{pool.kind}</span>
                </div>
                <div className="flex items-center gap-6 text-sm text-secondary">
                  <span>
                    {t('columns.quantity')}: <strong className="text-primary">{pool.quantity}</strong>
                  </span>
                  <span>{pool.tracksUnits ? t('tracked', { count: pool.activeUnits }) : t('untracked')}</span>
                  <span>
                    {t('columns.unavailable')}: {pool.upcomingUnavailability}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {canManage && <CreatePoolForm organizationId={active.organization.organizationId} />}
    </div>
  );
}
