import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { BookingDetail } from '@/features/bookings/booking-detail';
import { requireWorkspace } from '@/features/organizations/workspace';
import { getBooking, getBookingHistory } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { Button } from '@/ui/components/base/buttons/button';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('bookings'))('title') };
}

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations('bookings');
  const { active } = await requireWorkspace();
  if (!isUuid(id)) notFound();
  const booking = await getBooking(active, id).catch((error: unknown) => {
    if (isAppError(error) && error.code === 'NOT_FOUND') return null;
    throw error;
  });
  if (!booking) notFound();
  const history = await getBookingHistory(active, id);
  const isProvider = active.organization.kind === 'PROVIDER';
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Button color="link-gray" size="sm" href="/bookings" iconLeading={<ArrowLeft data-icon />} className="self-start">
        {t('title')}
      </Button>
      <BookingDetail
        key={booking.id}
        organizationId={active.organization.organizationId}
        booking={booking}
        isAgency={active.organization.kind === 'AGENCY'}
        canCancel={active.permissions.includes('booking:cancel')}
        canConfirm={isProvider && active.permissions.includes('booking:update')}
        canEdit={active.permissions.includes('booking:update')}
        canComplete={isProvider && active.permissions.includes('booking:complete')}
        history={history}
      />
    </div>
  );
}
