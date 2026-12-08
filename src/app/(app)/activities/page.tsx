import { Compass03 } from '@untitledui/icons';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { CreateActivityForm } from '@/features/activities/create-activity-form';
import { pick } from '@/features/activities/localized';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listActivities } from '@/modules/catalog';
import { Badge } from '@/ui/components/base/badges/badges';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('activities'))('title') };
}

const STATUS_COLOR = { DRAFT: 'gray', ACTIVE: 'success', ARCHIVED: 'gray' } as const;

export default async function ActivitiesPage() {
  const t = await getTranslations('activities');
  const locale = await getLocale();
  const { active } = await requireWorkspace();
  if (!active.organization.capabilities.includes('OPERATOR')) notFound();
  const activities = await listActivities(active);
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('title')}</h1>
        <p className="text-md text-tertiary">{t('subtitle')}</p>
      </div>
      {activities.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-secondary bg-primary px-6 py-10 text-center shadow-xs">
          <FeaturedIcon icon={Compass03} color="gray" theme="modern" size="lg" />
          <p className="text-md font-semibold text-primary">{t('empty')}</p>
        </section>
      ) : (
        <ul className="divide-y divide-secondary overflow-hidden rounded-xl border border-secondary bg-primary shadow-xs">
          {activities.map((activity) => (
            <li key={activity.id}>
              <Link
                href={`/activities/${activity.id}`}
                className="flex flex-col gap-2 px-4 py-4 transition hover:bg-primary_hover sm:flex-row sm:items-center sm:justify-between md:px-6"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-sm font-semibold text-primary">{pick(activity.name, locale)}</span>
                  <span className="text-sm text-tertiary">
                    {activity.type} · {t(`mode.${activity.bookingMode}`)} · {t(`unit.${activity.bookingUnit}`)}
                  </span>
                </div>
                <Badge color={STATUS_COLOR[activity.status]} size="md">
                  {t(`status.${activity.status}`)}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {active.permissions.includes('activity:manage') && (
        <CreateActivityForm organizationId={active.organization.organizationId} />
      )}
    </div>
  );
}
