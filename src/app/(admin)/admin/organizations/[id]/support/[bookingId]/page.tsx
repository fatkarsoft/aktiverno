import { ArrowLeft } from '@untitledui/icons';
import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BookingDetail } from '@/features/bookings/booking-detail';
import { requirePlatformAdminPage } from '@/features/organizations/workspace';
import { supportGetBooking } from '@/modules/reservations';
import { isAppError } from '@/shared/errors';
import { isUuid } from '@/shared/ids';
import { FormAlert } from '@/features/auth/auth-card';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations('support'))('title') };
}

/** One booking under support access: the organization's own read-only view, audited (SPR-011-T003). */
export default async function SupportBookingPage({ params }: { params: Promise<{ id: string; bookingId: string }> }) {
  const { id, bookingId } = await params;
  if (!isUuid(id) || !isUuid(bookingId)) notFound();
  const t = await getTranslations('support');
  const ctx = await requirePlatformAdminPage();
  const data = await supportGetBooking(ctx, id, bookingId).catch((error: unknown) => {
    if (isAppError(error) && (error.code === 'NOT_FOUND' || error.code === 'FORBIDDEN')) return null;
    throw error;
  });
  if (!data) notFound();
  return (
    <div className="flex flex-col gap-6">
      <Link
        href={`/admin/organizations/${id}/support`}
        className="flex items-center gap-1 text-sm font-semibold text-tertiary hover:text-secondary"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t('bookingsTitle')}
      </Link>
      <FormAlert tone="info">{t('readOnly')}</FormAlert>
      <BookingDetail
        key={data.booking.id}
        organizationId={id}
        booking={data.booking}
        isAgency={data.booking.providerId !== id}
        canCancel={false}
        canConfirm={false}
        canEdit={false}
        canComplete={false}
        history={data.history}
      />
    </div>
  );
}
