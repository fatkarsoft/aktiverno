import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Input, Label, Spinner, Text, TextField } from 'heroui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, View } from 'react-native';
import { BookingStatusChip } from '@/components/booking-status-chip';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { WhatsAppIcon } from '@/components/whatsapp-icon';
import { IconButton, InfoRow, ListRow, Section, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { bookingActions } from '@/lib/booking-actions';
import { canRecordOutcome, outcomeRefreshDelay } from '@/lib/booking-outcome';
import { activeMembership, useSession } from '@/lib/session';
import { transferMessage, whatsAppShareLink } from '@/lib/transfer-message';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';

const t = messages.detail;
// Advance the server's HTTP Date using elapsed time so a misconfigured phone clock cannot shift the start gate.
function timedBooking(booking: Booking, serverTime?: number) {
  const time = serverTime !== undefined && Number.isFinite(serverTime) ? serverTime : Date.now();
  return { booking, clockOffset: time - performance.now() };
}
type Outcome = 'complete' | 'no-show';
type HistoryEntry = {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  system: boolean;
  details: Record<string, unknown>;
};
const stamp = (wall: string) => `${wall.slice(8, 10)}.${wall.slice(5, 7)}.${wall.slice(0, 4)} ${wall.slice(11, 16)}`;

/** What happened to the booking (`GET /bookings/{id}/history`), newest first as the server sends it. */
function History({ path, version }: { path: string; version: number | undefined }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  useEffect(() => {
    if (version === undefined) return;
    const request = new AbortController();
    void api<{ data: HistoryEntry[] }>(path + '/history', { signal: request.signal }).then((result) => {
      if (!request.signal.aborted && result.ok) setEntries(result.data.data);
    });
    return () => request.abort();
  }, [path, version]);
  if (!entries || entries.length === 0) return null;
  return (
    <Section title={t.history}>
      {entries.map((h, i) => (
        <View key={h.id} className="flex-row gap-3">
          <View className="items-center">
            <View className={`mt-1.5 size-2.5 rounded-full ${i === 0 ? 'bg-accent' : 'bg-border'}`} />
            {i < entries.length - 1 && <View className="w-px flex-1 bg-border" />}
          </View>
          <View className="flex-1 gap-0.5 pb-1">
            <Text className="text-sm font-medium text-foreground">
              {t.actions[h.action.replace(/^booking\./, '')] ?? t.otherAction}
            </Text>
            <Text className="text-xs text-muted">
              {stamp(h.at)} · {h.system ? t.system : (h.actor ?? '')}
            </Text>
            {typeof h.details.reason === 'string' && (
              <Text className="text-sm text-foreground">{h.details.reason}</Text>
            )}
          </View>
        </View>
      ))}
    </Section>
  );
}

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
  const { data, error, refreshing, refresh, acceptWrite, pulling, pull } = useBookingRead(load);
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
  const actions = booking
    ? bookingActions(member?.kind, me?.permissions ?? [], booking, performance.now() + clockOffset)
    : null;
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  /** Cancel or withdraw: the server's answer replaces the booking; on an unknown result the latest state is read. */
  const write = async (action: 'cancel' | 'change/withdraw', body: object, done: string) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const result = await api<Booking>(path + '/' + action, { method: 'POST', body });
      if (result.ok) {
        acceptWrite(timedBooking(result.data, result.serverTime));
        setCancelling(false);
        setReason('');
        setNotice(done);
      } else {
        setActionError(problemMessage(result.problem));
        await refresh();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const cancelBooking = () => {
    if (reason.trim().length < 2) return setActionError(messages.approvals.reasonError);
    void write('cancel', { reason: reason.trim() }, t.cancelDone);
  };
  const withdraw = () =>
    Alert.alert(t.withdrawConfirm, undefined, [
      { text: t.keep, style: 'cancel' },
      { text: t.confirm, onPress: () => void write('change/withdraw', {}, t.withdrawn) },
    ]);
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
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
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
                  {(agency ? t.changeAgency : t.changeProvider)(
                    messages.approvals.deadline(booking.pendingChange.holdExpiresAt),
                  )}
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
              <InfoRow icon="pin" label={t.transfer} value={booking.hasTransfer ? booking.pickupPlace : t.noTransfer} />
              <InfoRow icon="note" label={t.notes} value={booking.notes} />
              {/* Transfer bookings, providers only: customer details to the driver over WhatsApp; the sender picks the recipient. */}
              {!agency && booking.hasTransfer && (booking.status === 'PENDING' || booking.status === 'CONFIRMED') && (
                <Button
                  testID="booking-whatsapp"
                  variant="outline"
                  className="mt-2"
                  onPress={() =>
                    void Linking.openURL(whatsAppShareLink(transferMessage(booking, t.whatsAppLabels))).catch(() =>
                      Alert.alert(t.whatsApp, messages.errors.generic),
                    )
                  }
                >
                  <WhatsAppIcon />
                  <Button.Label>{t.whatsApp}</Button.Label>
                </Button>
              )}
            </Section>
            <Section title={t.partySection}>
              {agency ? (
                <InfoRow icon="building" label={t.provider} value={booking.providerName} />
              ) : (
                <InfoRow icon="building" label={t.agency} value={booking.agencyName ?? t.direct} />
              )}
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
              {booking.unitPriceMinor !== null && (
                <InfoRow
                  icon="tag"
                  label={t.unitPrice(booking.units > 0)}
                  value={t.price(booking.unitPriceMinor, booking.currency)}
                />
              )}
              <InfoRow
                icon="xCircle"
                label={t.cancelled}
                value={
                  booking.status === 'CANCELLED'
                    ? [booking.cancelSource && t.cancelSource[booking.cancelSource], booking.cancelReason]
                        .filter(Boolean)
                        .join(' — ') || null
                    : null
                }
              />
            </Section>
            {actions && (actions.edit || actions.cancel || actions.withdraw || actions.decide) && !error && (
              <Section title={t.actionsTitle} flush>
                {actions.decide && (
                  <ListRow
                    icon="checkCircle"
                    tone="warning"
                    title={t.decide}
                    testID="booking-decide"
                    onPress={() => router.navigate('/approvals')}
                    last={!actions.edit && !actions.withdraw && !actions.cancel}
                  />
                )}
                {actions.edit && (
                  <ListRow
                    icon="edit"
                    title={t.edit}
                    testID="booking-edit"
                    onPress={() => router.push({ pathname: '/booking-edit/[id]', params: { id: booking.id } })}
                    last={!actions.withdraw && !actions.cancel}
                  />
                )}
                {actions.withdraw && (
                  <ListRow
                    icon="arrowPath"
                    tone="default"
                    title={t.withdraw}
                    testID="booking-withdraw"
                    onPress={busy ? undefined : withdraw}
                    last={!actions.cancel}
                  />
                )}
                {actions.cancel && !cancelling && (
                  <ListRow
                    icon="xCircle"
                    tone="danger"
                    title={t.cancelBooking}
                    testID="booking-cancel"
                    onPress={() => {
                      setCancelling(true);
                      setActionError(null);
                    }}
                    last
                  />
                )}
                {actions.cancel && cancelling && (
                  <View className="gap-3 p-4">
                    <TextField isDisabled={busy}>
                      <Label>{t.cancelReason}</Label>
                      <Input
                        testID="booking-cancel-reason"
                        value={reason}
                        maxLength={500}
                        editable={!busy}
                        onChangeText={setReason}
                      />
                    </TextField>
                    <View className="flex-row gap-2">
                      <Button
                        className="flex-1"
                        variant="outline"
                        isDisabled={busy}
                        onPress={() => setCancelling(false)}
                      >
                        {t.keep}
                      </Button>
                      <Button
                        className="flex-1"
                        variant="danger"
                        testID="booking-cancel-confirm"
                        isDisabled={busy}
                        onPress={cancelBooking}
                      >
                        {t.cancelConfirm}
                      </Button>
                    </View>
                  </View>
                )}
              </Section>
            )}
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
        {notice && (
          <Text className="text-success" accessibilityLiveRegion="polite">
            {notice}
          </Text>
        )}
        {booking && <History path={path} version={booking.version} />}
      </ScrollView>
    </Screen>
  );
}
