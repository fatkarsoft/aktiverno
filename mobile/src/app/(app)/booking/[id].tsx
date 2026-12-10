import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Card, Spinner, Text } from 'heroui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, RefreshControl, ScrollView, View } from 'react-native';
import { BookingStatusChip } from '@/components/booking-status-chip';
import { Screen } from '@/components/screen';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { canRecordOutcome } from '@/lib/booking-outcome';
import { activeMembership, useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';

const t = messages.detail;
// Advance the server's HTTP Date using elapsed time so a misconfigured phone clock cannot shift the start gate.
function timedBooking(booking: Booking, serverTime?: number) {
  const time = serverTime !== undefined && Number.isFinite(serverTime) ? serverTime : Date.now();
  return { booking, clockOffset: time - performance.now() };
}
type Outcome = 'complete' | 'no-show';

export default function BookingRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <BookingDetail key={id} id={id} />;
}

function BookingDetail({ id }: { id: string }) {
  const router = useRouter();
  const { me } = useSession();
  const member = me && activeMembership(me);
  const path = '/bookings/' + encodeURIComponent(id);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const result = await api<Booking>(path, { signal });
      return result.ok ? { ok: true as const, data: timedBooking(result.data, result.serverTime) } : result;
    },
    [path],
  );
  const { data, error, refreshing, refresh, acceptWrite } = useBookingRead(load);
  const booking = data?.booking;
  const clockOffset = data?.clockOffset ?? 0;
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (booking?.status !== 'CONFIRMED') return;
    const start = Date.parse(booking.start + '+03:00');
    const delay = start - (performance.now() + clockOffset);
    if (delay <= 0 || delay > 2147483647) return;
    const timer = setTimeout(() => tick((value) => value + 1), delay + 1);
    return () => clearTimeout(timer);
  }, [booking, clockOffset]);
  const submit = async (outcome: Outcome) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setActionError(null);
    try {
      const result = await api<Booking>(path + '/' + outcome, { method: 'POST' });
      if (result.ok) {
        acceptWrite(timedBooking(result.data, result.serverTime));
      } else {
        const latest = await refresh();
        if (latest?.booking.status !== (outcome === 'complete' ? 'COMPLETED' : 'NO_SHOW'))
          setActionError(problemMessage(result.problem));
      }
    } catch {
      const latest = await refresh();
      if (latest?.booking.status !== (outcome === 'complete' ? 'COMPLETED' : 'NO_SHOW'))
        setActionError(problemMessage({ reason: 'NETWORK' }));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const confirm = (outcome: Outcome) => {
    if (!booking || busy) return;
    Alert.alert(
      outcome === 'complete' ? t.confirmComplete(booking.number) : t.confirmNoShow(booking.number),
      undefined,
      [
        { text: t.cancel, style: 'cancel' },
        { text: t.confirm, onPress: () => void submit(outcome) },
      ],
    );
  };
  const rows = booking
    ? [
        [t.guest, booking.leadGuestName],
        [t.phone, booking.leadGuestPhone],
        member?.kind === 'AGENCY' ? [t.provider, booking.providerName] : [t.agency, booking.agencyName ?? t.direct],
        [t.reference, booking.agencyReference],
        [t.pickup, booking.pickupInfo],
        [t.notes, booking.notes],
        [t.total, booking.totalMinor === null ? null : t.price(booking.totalMinor, booking.currency)],
      ]
    : [];
  return (
    <Screen>
      <View className="items-start py-2">
        <Button variant="ghost" testID="booking-back" onPress={() => router.dismissTo('/bookings')}>
          {t.back}
        </Button>
      </View>
      <ScrollView
        contentContainerClassName="gap-4 pb-12"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        {error && (
          <>
            <Text className="text-danger">{error}</Text>
            <Button variant="outline" onPress={() => void refresh()}>
              {messages.retry}
            </Button>
          </>
        )}
        {!booking && !error && !refreshing && <Spinner />}
        {booking && (
          <>
            <View className="flex-row items-center justify-between">
              <Text type="h4" testID="booking-detail">
                {t.title(booking.number)}
              </Text>
              <BookingStatusChip status={booking.status} />
            </View>
            <Card>
              <Card.Header>
                <Card.Title>{booking.activityName}</Card.Title>
                <Card.Description>{t.when(booking.start, booking.end)}</Card.Description>
              </Card.Header>
              <Card.Body className="gap-3">
                <Text>
                  {[
                    booking.units > 0 && messages.bookings.vehicles(booking.units),
                    messages.bookings.people(booking.participants),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {rows.map(
                  ([label, value]) =>
                    value && (
                      <View key={label}>
                        <Text className="text-muted">{label}</Text>
                        <Text>{value}</Text>
                      </View>
                    ),
                )}
              </Card.Body>
            </Card>
            {!error &&
              canRecordOutcome(member?.kind, me?.permissions ?? [], booking, performance.now() + clockOffset) && (
                <>
                  <Button testID="booking-complete" isDisabled={busy} onPress={() => confirm('complete')}>
                    {t.complete}
                  </Button>
                  <Button
                    testID="booking-no-show"
                    variant="outline"
                    isDisabled={busy}
                    onPress={() => confirm('no-show')}
                  >
                    {t.noShow}
                  </Button>
                </>
              )}
          </>
        )}
        {actionError && <Text className="text-danger">{actionError}</Text>}
      </ScrollView>
    </Screen>
  );
}
