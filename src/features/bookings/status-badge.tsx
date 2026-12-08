'use client';

import { useTranslations } from 'next-intl';
import type { BookingView } from '@/modules/reservations/contracts/views';
import { Badge } from '@/ui/components/base/badges/badges';

const COLOR = {
  PENDING: 'warning',
  CONFIRMED: 'success',
  CANCELLED: 'error',
  COMPLETED: 'gray',
  NO_SHOW: 'gray',
} as const;

export function BookingStatusBadge({ status }: { status: BookingView['status'] }) {
  const t = useTranslations('bookings.status');
  return (
    <Badge color={COLOR[status]} size="sm">
      {t(status)}
    </Badge>
  );
}
