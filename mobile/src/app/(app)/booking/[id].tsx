import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Spinner, Text } from 'heroui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, View } from 'react-native';
import { BookingStatusChip } from '@/components/booking-status-chip';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { IconButton, InfoRow, Section, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { canRecordOutcome, outcomeRefreshDelay } from '@/lib/booking-outcome';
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
    const delay = outcomeRefreshDelay(booking.start, performance.now() + clockOffset);
    if (delay === null) return;
    const timer = setTimeout(() => tick((value) => value + 1), delay);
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
  const agency = member?.kind === 'AGENCY';
  const warning = useToneColor('warning');
  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const day = booking ? `${booking.start.slice(8, 10)}.${booking.start.slice(5, 7)}.${booking.start.slice(0, 4)}` : '';
  return (
    <Screen>
      <View className="flex-row items-center gap-3 py-3">
        <IconButton icon="back" label={t.back} testID="booking-back" onPress={close} />
        <Text className="flex-1 text-lg font-semibold text-foreground" testID={booking ? 'booking-detail' : undefined}>
          {booking ? t.title(booking.number) : ''}
        </Text>
        {booking && <BookingStatusChip status={booking.status} />}
      </View>
      <ScrollView
        contentContainerClassName="gap-5 pb-12"
        showsVerticalScrollIndicator={false}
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
            <View className="gap-4 rounded-3xl bg-accent p-5">
              <View className="gap-1">
                <Text className="text-sm font-medium text-white/80">{t.activity}</Text>
                <Text className="text-2xl font-semibold text-accent-foreground">{booking.activityName}</Text>
              </View>
              <View className="flex-row gap-3">
                {[
                  { icon: 'calendar' as const, label: t.date, value: day },
                  {
                    icon: 'clock' as const,
                    label: t.time,
                    value: `${booking.start.slice(11, 16)}–${booking.end.slice(11, 16)}`,
                  },
                ].map((item) => (
                  <View
                    key={item.label}
                    className="flex-1 flex-row items-center gap-2 rounded-2xl bg-white/15 px-3 py-2.5"
                  >
                    <Icon name={item.icon} color="#fff" size={18} />
                    <View>
                      <Text className="text-xs text-white/80">{item.label}</Text>
                      <Text className="text-base font-semibold text-accent-foreground">{item.value}</Text>
                    </View>
                  </View>
                ))}
              </View>
              <View className="flex-row gap-3">
                {booking.units > 0 && (
                  <View className="flex-1 flex-row items-center gap-2 rounded-2xl bg-white/15 px-3 py-2.5">
                    <Icon name="vehicle" color="#fff" size={18} />
                    <Text className="text-base font-semibold text-accent-foreground">
                      {messages.bookings.vehicles(booking.units)}
                    </Text>
                  </View>
                )}
                <View className="flex-1 flex-row items-center gap-2 rounded-2xl bg-white/15 px-3 py-2.5">
                  <Icon name="people" color="#fff" size={18} />
                  <Text className="text-base font-semibold text-accent-foreground">
                    {messages.bookings.people(booking.participants)}
                  </Text>
                </View>
              </View>
            </View>
            {booking.pendingChange && (
              <View className="gap-2 rounded-2xl border border-warning bg-warning-soft p-4">
                <View className="flex-row items-center gap-2">
                  <Icon name="warning" color={warning} size={20} />
                  <Text className="text-base font-semibold text-foreground">{t.pendingChange}</Text>
                </View>
                <Text className="text-sm text-foreground">
                  {t.when(booking.pendingChange.start, booking.pendingChange.end)} ·{' '}
                  {[
                    booking.pendingChange.units > 0 && messages.bookings.vehicles(booking.pendingChange.units),
                    messages.bookings.people(booking.pendingChange.participants),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <Text className="text-xs text-muted">
                  {t.holdUntil}: {messages.approvals.deadline(booking.pendingChange.holdExpiresAt)}
                </Text>
              </View>
            )}
            {booking.status === 'PENDING' && booking.holdExpiresAt && (
              <View className="flex-row items-center gap-2 rounded-2xl border border-warning bg-warning-soft p-4">
                <Icon name="clock" color={warning} size={20} />
                <Text className="flex-1 text-sm text-foreground">
                  {t.holdUntil}: {messages.approvals.deadline(booking.holdExpiresAt)}
                </Text>
              </View>
            )}
            <Section title={t.guestSection}>
              <InfoRow icon="user" label={t.guest} value={booking.leadGuestName} />
              <InfoRow
                icon="phone"
                label={t.phone}
                value={booking.leadGuestPhone}
                onPress={() => void Linking.openURL('tel:' + booking.leadGuestPhone.replace(/[^\d+]/g, ''))}
              />
              <InfoRow icon="pin" label={t.pickup} value={booking.pickupInfo} />
              <InfoRow icon="note" label={t.notes} value={booking.notes} />
            </Section>
            <Section title={t.partySection}>
              {agency ? (
                <InfoRow icon="building" label={t.provider} value={booking.providerName} />
              ) : (
                <InfoRow icon="building" label={t.agency} value={booking.agencyName ?? t.direct} />
              )}
              <InfoRow icon="tag" label={t.reference} value={booking.agencyReference} />
              <InfoRow
                icon="money"
                label={t.total}
                value={
                  booking.totalMinor === null
                    ? agency
                      ? t.noPrice
                      : null
                    : t.price(booking.totalMinor, booking.currency)
                }
              />
              <InfoRow icon="xCircle" label={t.cancelled} value={booking.cancelReason} />
            </Section>
            {!error &&
              canRecordOutcome(member?.kind, me?.permissions ?? [], booking, performance.now() + clockOffset) && (
                <View className="gap-3">
                  <Button testID="booking-complete" size="lg" isDisabled={busy} onPress={() => confirm('complete')}>
                    {t.complete}
                  </Button>
                  <Button
                    testID="booking-no-show"
                    size="lg"
                    variant="outline"
                    isDisabled={busy}
                    onPress={() => confirm('no-show')}
                  >
                    {t.noShow}
                  </Button>
                </View>
              )}
          </>
        )}
        {actionError && <Text className="text-danger">{actionError}</Text>}
      </ScrollView>
    </Screen>
  );
}
