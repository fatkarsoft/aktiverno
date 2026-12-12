import { Chip, type ChipColor } from 'heroui-native';
import { messages } from '@/i18n';
import type { BookingStatus } from '@/lib/types';

/** Same colors as the web's `BookingStatusBadge` (src/features/bookings/status-badge.tsx). */
export const STATUS_TONE: Record<BookingStatus, ChipColor> = {
  PENDING: 'warning',
  CONFIRMED: 'success',
  CANCELLED: 'danger',
  COMPLETED: 'default',
  NO_SHOW: 'default',
};

export function BookingStatusChip({ status }: { status: BookingStatus }) {
  return (
    <Chip size="sm" variant="soft" color={STATUS_TONE[status]}>
      {messages.bookings.status[status]}
    </Chip>
  );
}
