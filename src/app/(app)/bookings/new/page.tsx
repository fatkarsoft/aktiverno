import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { NewBookingForm } from '@/features/bookings/new-booking-form';
import { ProviderOnlyNotice } from '@/features/organizations/provider-only-notice';
import { requireWorkspace } from '@/features/organizations/workspace';
import { listActivities } from '@/modules/catalog';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bookings'))('new') };
}

/** A booking entered by the provider's staff (phone or walk-in), confirmed at once (owner decision 2026-12-08). */
export default async function NewBookingPage() {
  const t = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  if (active.organization.kind !== 'PROVIDER') return <ProviderOnlyNotice />;
  const activities = (await listActivities(active))
    .filter((a) => a.status === 'ACTIVE')
    .map((a) => ({
      id: a.id,
      name: a.name,
      bookingMode: a.bookingMode,
      bookingUnit: a.bookingUnit,
      categories: a.categories.map((c) => ({ code: c.code, name: c.name })),
    }));
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('new')}</h1>
        <p className="text-md text-tertiary">{t('newSubtitle')}</p>
      </div>
      <NewBookingForm
        key={active.organization.organizationId}
        organizationId={active.organization.organizationId}
        activities={activities}
        today={utcToWallTime(new Date(), TIME_ZONE).slice(0, 10)}
        canOverride={active.permissions.includes('booking:update')}
        canCreate={active.permissions.includes('booking:create')}
        availabilityChannel={`private-org-${active.organization.organizationId}`}
      />
    </div>
  );
}
