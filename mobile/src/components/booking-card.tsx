import { Text } from 'heroui-native';
import { Pressable, View } from 'react-native';
import { messages } from '@/i18n';
import type { Booking } from '@/lib/types';
import { BookingStatusChip, STATUS_TONE } from './booking-status-chip';
import { Icon } from './icon';
import { useToneColor } from './ui';

const time = (wall: string) => wall.slice(11, 16);
const date = (wall: string) => `${wall.slice(8, 10)}.${wall.slice(5, 7)}`;

const ACCENT_BAR: Record<keyof typeof STATUS_TONE, string> = {
  PENDING: 'bg-warning',
  CONFIRMED: 'bg-success',
  CANCELLED: 'bg-danger',
  COMPLETED: 'bg-muted',
  NO_SHOW: 'bg-muted',
};

/**
 * A booking in a list (SPR-015-T009): time block, activity, guest, vehicles/people and the other party, with the
 * status as color bar and chip. `showDate` adds the day for lists that span several days.
 */
export function BookingCard({
  booking,
  party,
  showDate = false,
  onPress,
}: {
  booking: Booking;
  party: string | null;
  showDate?: boolean;
  onPress: () => void;
}) {
  const muted = useToneColor('muted');
  const changeRequested = booking.pendingChange !== null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${messages.detail.title(booking.number)}, ${booking.activityName}, ${time(booking.start)}`}
      testID={`booking-${booking.number}`}
      onPress={onPress}
      className="flex-row overflow-hidden rounded-2xl border border-border bg-surface active:bg-surface-secondary"
      style={{ boxShadow: '0px 1px 2px rgba(10, 13, 18, 0.05)' }}
    >
      <View className={`w-1 ${ACCENT_BAR[booking.status]}`} />
      <View className="w-[72px] items-center justify-center gap-0.5 border-r border-border bg-background-secondary py-3">
        {showDate && <Text className="text-xs font-medium text-muted">{date(booking.start)}</Text>}
        <Text className="text-lg font-semibold text-foreground">{time(booking.start)}</Text>
        <Text className="text-xs text-muted">{time(booking.end)}</Text>
      </View>
      <View className="flex-1 gap-1.5 px-3.5 py-3">
        <View className="flex-row items-start justify-between gap-2">
          <Text className="flex-1 text-base font-semibold text-foreground" numberOfLines={1}>
            {booking.activityName}
          </Text>
          <BookingStatusChip status={booking.status} />
        </View>
        <Text className="text-sm text-foreground" numberOfLines={1}>
          {booking.leadGuestName}
        </Text>
        <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
          {booking.units > 0 && (
            <View className="flex-row items-center gap-1">
              <Icon name="vehicle" color={muted} size={14} />
              <Text className="text-xs text-muted">{messages.bookings.vehicles(booking.units)}</Text>
            </View>
          )}
          <View className="flex-row items-center gap-1">
            <Icon name="people" color={muted} size={14} />
            <Text className="text-xs text-muted">{messages.bookings.people(booking.participants)}</Text>
          </View>
          <Text className="text-xs text-muted">No {booking.number}</Text>
        </View>
        {(party || changeRequested) && (
          <View className="flex-row items-center justify-between gap-2">
            {party ? (
              <Text className="flex-1 text-xs text-muted" numberOfLines={1}>
                {party}
              </Text>
            ) : (
              <View />
            )}
            {changeRequested && (
              <Text className="text-xs font-medium text-warning">{messages.bookings.changeRequested}</Text>
            )}
          </View>
        )}
      </View>
    </Pressable>
  );
}
