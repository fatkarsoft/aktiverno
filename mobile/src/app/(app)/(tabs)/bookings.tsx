import { useRouter } from 'expo-router';
import { Button, Card, Spinner, Text } from 'heroui-native';
import { useCallback } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { BookingStatusChip } from '@/components/booking-status-chip';
import { Screen } from '@/components/screen';
import { messages } from '@/i18n';
import { readApi } from '@/lib/api';
import { todayInIstanbul } from '@/lib/config';
import { activeMembership, useSession } from '@/lib/session';
import { useBookingRead } from '@/lib/use-booking-read';
import type { Booking } from '@/lib/types';

const timeOf = (wall: string) => wall.slice(11, 16);

/**
 * Today's bookings (M0 spike, SPR-015-T001): the provider's bookings or the agency's own, from `GET /api/v1/bookings`.
 * Refreshes on pull, on focus and when the app returns to the foreground (no realtime yet, ADR-0017).
 */
export default function Bookings() {
  const { me, signOut } = useSession();
  const membership = me ? activeMembership(me) : undefined;
  const router = useRouter();
  const load = useCallback(async (signal: AbortSignal) => {
    const day = todayInIstanbul();
    const query = new URLSearchParams({ from: day, to: day, limit: '100' });
    const rows: Booking[] = [];
    while (true) {
      const result = await readApi('/bookings', query, signal);
      if (!result.ok) return result;
      rows.push(...result.data.data);
      if (!result.data.nextCursor) return { ok: true as const, data: rows };
      if (signal.aborted) return { ok: false as const, problem: { status: 0 } };
      query.set('cursor', result.data.nextCursor);
    }
  }, []);
  const { data: bookings, error, refreshing, refresh } = useBookingRead(load);
  const isAgency = membership?.kind === 'AGENCY';
  return (
    <Screen>
      <View className="flex-row items-center justify-between py-4">
        <View className="flex-1 gap-0.5">
          <Text testID="bookings-title" type="h4">
            {isAgency ? messages.bookings.agencyTitle : messages.bookings.title}
          </Text>
          <Text className="text-muted">{membership?.name}</Text>
        </View>
        <Button testID="sign-out" size="sm" variant="ghost" onPress={() => void signOut()}>
          {messages.signOut}
        </Button>
      </View>
      {bookings === null && !error ? (
        <View className="flex-1 items-center justify-center">
          <Spinner />
        </View>
      ) : (
        <FlatList
          data={bookings ?? []}
          keyExtractor={(b) => b.id}
          contentContainerClassName="gap-3 pb-8"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
          ListHeaderComponent={error ? <Text className="text-danger">{error}</Text> : undefined}
          ListEmptyComponent={
            error ? undefined : <Text className="py-8 text-center text-muted">{messages.bookings.empty}</Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              testID={`booking-${item.number}`}
              onPress={() => router.push({ pathname: '/booking/[id]', params: { id: item.id } })}
            >
              <Card>
                <Card.Header className="flex-row items-center justify-between">
                  <Text className="font-semibold">
                    {timeOf(item.start)}–{timeOf(item.end)}
                  </Text>
                  <BookingStatusChip status={item.status} />
                </Card.Header>
                <Card.Body className="gap-1">
                  <Card.Title>
                    #{item.number} · {item.activityName}
                  </Card.Title>
                  <Card.Description>
                    {item.leadGuestName} · {item.units > 0 ? `${messages.bookings.vehicles(item.units)}, ` : ''}
                    {messages.bookings.people(item.participants)}
                  </Card.Description>
                  <Card.Description>{isAgency ? item.providerName : (item.agencyName ?? '')}</Card.Description>
                </Card.Body>
              </Card>
            </Pressable>
          )}
        />
      )}
    </Screen>
  );
}
