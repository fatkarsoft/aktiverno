import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { NewBookingForm } from '@/features/bookings/new-booking-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listProviderOffers } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('providers'))('bookTitle') };
}

/** An agency's booking request at a provider: pending until the provider confirms (SPR-007, BR-BKG-02/03). */
export default async function AgencyBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ activity?: string | string[] }>;
}) {
  const { id } = await params;
  const { activity } = await searchParams;
  const t = await getTranslations('providers');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'AGENCY') redirect('/');
  if (id.length > 64) notFound();
  const result = await listProviderOffers(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!result) notFound();
  const activities = result.activities.map((a) => ({
    id: a.id,
    name: a.name,
    bookingMode: a.bookingMode,
    bookingUnit: a.bookingUnit,
    categories: a.categories.map((c) => ({ code: c.code, name: c.name })),
  }));
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Button
        color="link-gray"
        size="sm"
        href={`/providers/${result.provider.id}`}
        iconLeading={<ArrowLeft data-icon />}
        className="self-start"
      >
        {result.provider.name}
      </Button>
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('bookTitle')}</h1>
        <p className="text-md text-tertiary">{t('bookSubtitle', { provider: result.provider.name })}</p>
      </div>
      <NewBookingForm
        key={`${active.organization.organizationId}:${result.provider.id}`}
        organizationId={active.organization.organizationId}
        activities={activities}
        today={utcToWallTime(new Date(), TIME_ZONE).slice(0, 10)}
        canOverride={false}
        canCreate={active.permissions.includes('booking:create')}
        apiBase={`/api/v1/providers/${result.provider.id}`}
        forAgency
        availabilityChannel={`private-availability-${result.provider.id}`}
        backHref={`/providers/${result.provider.id}`}
        initialActivityId={typeof activity === 'string' ? activity : undefined}
      />
    </div>
  );
}
