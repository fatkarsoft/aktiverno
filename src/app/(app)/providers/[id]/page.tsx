import { ArrowLeft, Compass03 } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { requireWorkspace } from '@/features/organizations/workspace';
import { formatLira } from '@/features/shared/money';
import { listProviderOffers } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { Badge } from '@/ui/components/base/badges/badges';
import { Button } from '@/ui/components/base/buttons/button';
import { FeaturedIcon } from '@/ui/components/foundations/featured-icon/featured-icon';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('providers'))('title') };
}

/** Agencies: a provider's activities on sale, with today's prices (SPR-007). */
export default async function ProviderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations('providers');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'AGENCY') redirect('/');
  if (id.length > 64) notFound();
  const result = await listProviderOffers(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!result) notFound();
  const { provider, activities } = result;
  const canBook = active.permissions.includes('booking:create');
  return (
    <div className="flex flex-col gap-6">
      <Button
        color="link-gray"
        size="sm"
        href="/providers"
        iconLeading={<ArrowLeft data-icon />}
        className="self-start"
      >
        {t('back')}
      </Button>
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{provider.name}</h1>
        {(provider.contactPhone || provider.contactEmail) && (
          <p className="text-md text-tertiary">
            {t('contact')}: {[provider.contactPhone, provider.contactEmail].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      {activities.length === 0 ? (
        <section className="flex flex-col items-center gap-3 rounded-xl border border-secondary bg-primary px-6 py-10 text-center shadow-xs">
          <FeaturedIcon icon={Compass03} color="gray" theme="modern" size="lg" />
          <p className="text-md font-semibold text-primary">{t('noActivities')}</p>
        </section>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {activities.map((a) => (
            <li key={a.id} className="flex flex-col gap-3 rounded-xl border border-secondary bg-primary p-5 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-md font-semibold text-primary">{a.name}</h2>
                <Badge color="gray" size="sm">
                  {a.bookingMode === 'SESSION' ? t('session') : t('rental')}
                </Badge>
                {a.durationMinutes && (
                  <Badge color="gray" size="sm">
                    {t('duration', { minutes: a.durationMinutes })}
                  </Badge>
                )}
              </div>
              {a.description && <p className="line-clamp-3 text-sm text-tertiary">{a.description}</p>}
              <dl className="flex flex-col gap-1 text-sm">
                <dt className="text-tertiary">{t('today')}</dt>
                {a.todayPrices.map((p) => {
                  const label =
                    p.categoryCode === null
                      ? t('perUnit')
                      : (a.categories.find((c) => c.code === p.categoryCode)?.name ?? p.categoryCode);
                  return (
                    <dd key={p.categoryCode ?? 'unit'} className="flex justify-between gap-4 text-secondary">
                      <span>{label}</span>
                      <span className="tabular-nums">
                        {p.amountMinor === null ? t('noPrice') : `${formatLira(p.amountMinor)} TL`}
                      </span>
                    </dd>
                  );
                })}
              </dl>
              {a.meetingPoint && (
                <p className="text-sm text-tertiary">
                  {t('meetingPoint')}: {a.meetingPoint}
                </p>
              )}
              <p className="text-sm text-tertiary">
                {a.cancellationCutoffMinutes === 0
                  ? t('cancellationUntilStart')
                  : t('cancellation', {
                      hours: Math.floor(a.cancellationCutoffMinutes / 60),
                      minutes: a.cancellationCutoffMinutes % 60,
                    })}
              </p>
              {canBook && (
                <Button
                  size="md"
                  href={`/providers/${provider.id}/book?activity=${a.id}`}
                  className="mt-auto self-start"
                >
                  {t('book')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
