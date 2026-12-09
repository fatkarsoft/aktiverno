import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { NewBookingForm, type EditTarget } from '@/features/bookings/new-booking-form';
import { requireWorkspace } from '@/features/organizations/workspace';
import { formatLira } from '@/features/shared/money';
import { getActivity } from '@/modules/catalog';
import { getBooking, getProviderOffer } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bookings'))('editTitle') };
}

const orNull = <T,>(promise: Promise<T>) =>
  promise.catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });

/** Modify a booking (S8): staff directly; agencies directly while pending, as a change request once confirmed. */
export default async function EditBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  if (!isUuid(id)) notFound();
  const booking = await orNull(getBooking(active, id));
  if (!booking) notFound();
  const isAgency = active.organization.kind === 'AGENCY';
  const open = booking.status === 'PENDING' || booking.status === 'CONFIRMED';
  if (!active.permissions.includes('booking:update') || !open || new Date(`${booking.start}:00+03:00`) <= new Date()) {
    redirect(`/bookings/${id}`);
  }
  const activity = isAgency
    ? (await orNull(getProviderOffer(active, booking.providerId, booking.activityId)))?.activity
    : await orNull(getActivity(active, booking.activityId));
  if (!activity) redirect(`/bookings/${id}`);
  const option = {
    id: activity.id,
    name: activity.name,
    bookingMode: activity.bookingMode,
    bookingUnit: activity.bookingUnit,
    categories: activity.categories.map((c) => ({ code: c.code, name: c.name })),
  };
  const edit: EditTarget = {
    bookingId: booking.id,
    version: booking.version,
    date: booking.start.slice(0, 10),
    ...(booking.sessionId
      ? { sessionId: booking.sessionId }
      : { start: booking.start.slice(11), end: booking.end.slice(11) }),
    ...(activity.bookingUnit === 'PARTICIPANT'
      ? {
          counts: Object.fromEntries(
            booking.lines.filter((l) => l.categoryCode).map((l) => [l.categoryCode!, String(l.quantity)]),
          ),
        }
      : { units: String(booking.units), people: String(booking.participants) }),
    // The provider's price (ADR-0014); an agency request is priced when it is confirmed, not while editing it.
    priceable: !isAgency && booking.status === 'CONFIRMED',
    unitPrice: booking.unitPriceMinor !== null ? formatLira(booking.unitPriceMinor) : '',
    total: booking.unitPriceMinor === null && booking.totalMinor !== null ? formatLira(booking.totalMinor) : '',
    guest: {
      name: booking.leadGuestName,
      phone: booking.leadGuestPhone,
      pickup: booking.pickupInfo ?? '',
      notes: booking.notes ?? '',
      reference: booking.agencyReference ?? '',
    },
    needsApproval: isAgency && booking.status === 'CONFIRMED',
  };
  return (
    <div className="flex flex-col gap-6">
      <Button
        color="link-gray"
        size="sm"
        href={`/bookings/${id}`}
        iconLeading={<ArrowLeft data-icon />}
        className="self-start"
      >
        {booking.reference}
      </Button>
      <div className="flex flex-col gap-1">
        <h1 className="text-display-xs font-semibold text-primary">{t('editTitle')}</h1>
        <p className="text-md text-tertiary">{t('editSubtitle')}</p>
      </div>
      <NewBookingForm
        key={`${booking.id}:${booking.version}`}
        organizationId={active.organization.organizationId}
        activities={[option]}
        today={utcToWallTime(new Date(), TIME_ZONE).slice(0, 10)}
        canCreate
        apiBase={isAgency ? `/api/v1/providers/${booking.providerId}` : '/api/v1'}
        forAgency={isAgency}
        backHref={`/bookings/${id}`}
        edit={edit}
        availabilityChannel={
          isAgency ? `private-availability-${booking.providerId}` : `private-org-${active.organization.organizationId}`
        }
      />
    </div>
  );
}
