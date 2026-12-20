import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Input, Label, Spinner, Switch, Text, TextField } from 'heroui-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { DateStrip } from '@/components/date-strip';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { IconButton, Section, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { priceMinor, type Slot } from '@/lib/booking-form';
import { formatPhone } from '@/lib/phone';
import { todayInIstanbul } from '@/lib/config';
import { activeMembership, useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';

const t = messages.edit;
const f = messages.form;
const lira = (minor: number) => (minor / 100).toFixed(2).replace('.', ',').replace(',00', '');

export default function EditRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <EditBooking key={id} id={id} />;
}

/**
 * Edit a booking (SPR-015-T010, web `/bookings/{id}/edit`): day and start time, vehicles, people, guest details and —
 * for the provider's confirmed bookings — the total. Only what changed is sent, with the version read (412 when the
 * booking changed meanwhile). An agency's new time or vehicle count on a confirmed booking becomes a change request.
 */
function EditBooking({ id }: { id: string }) {
  const router = useRouter();
  const { me } = useSession();
  const agency = !!me && activeMembership(me)?.kind === 'AGENCY';
  const path = '/bookings/' + encodeURIComponent(id);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [day, setDay] = useState('');
  const [start, setStart] = useState<Slot | null>(null);
  const [fields, setFields] = useState({
    units: '',
    people: '',
    name: '',
    phone: '',
    notes: '',
    pickupPlace: '',
    total: '',
  });
  const [hasTransfer, setHasTransfer] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const muted = useToneColor('muted');

  const load = useCallback(async () => {
    setLoadError(null);
    const result = await api<Booking>(path);
    if (!result.ok) return setLoadError(problemMessage(result.problem));
    const b = result.data;
    setBooking(b);
    setHasTransfer(b.hasTransfer);
    setDay(b.start.slice(0, 10));
    setStart(null);
    setFields({
      units: b.units > 0 ? String(b.units) : '',
      people: String(b.participants),
      name: b.leadGuestName,
      phone: b.leadGuestPhone,
      notes: b.notes ?? '',
      pickupPlace: b.pickupPlace ?? '',
      total: b.totalMinor === null ? '' : lira(b.totalMinor),
    });
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);

  // The day's start times; the booking's own vehicles count as free so its time and overlapping times stay selectable.
  useEffect(() => {
    if (!booking || !day) return;
    setSlots(null);
    const request = new AbortController();
    const base = agency ? `/providers/${encodeURIComponent(booking.providerId)}` : '';
    void api<{ data: (Slot & { reason?: string })[] }>(
      `${base}/activities/${encodeURIComponent(booking.activityId)}/availability/slots?date=${day}&bookingId=${encodeURIComponent(booking.id)}`,
      { signal: request.signal },
    ).then((result) => {
      if (request.signal.aborted) return;
      setSlots(result.ok ? result.data.data.filter((s) => s.reason !== 'CUTOFF_PASSED') : []);
    });
    return () => request.abort();
  }, [booking, day, agency]);

  if (!booking) {
    return (
      <Screen>
        <View className="flex-row items-center gap-3 py-3">
          <IconButton icon="back" label={messages.detail.back} onPress={() => router.back()} />
        </View>
        {loadError ? (
          <View className="gap-3">
            <Text className="text-danger">{loadError}</Text>
            <Button variant="outline" onPress={() => void load()}>
              {messages.retry}
            </Button>
          </View>
        ) : (
          <Spinner />
        )}
      </Screen>
    );
  }

  const today = todayInIstanbul();
  const currentStart = booking.start;
  const chosenStart = start?.start ?? currentStart;
  const moved = chosenStart !== currentStart;
  const resized = fields.units !== (booking.units > 0 ? String(booking.units) : '');
  const slotChanged = moved || resized;
  const asChange = agency && booking.status === 'CONFIRMED' && slotChanged;
  // The provider prices confirmed bookings (ADR-0014); agency requests are priced when they are confirmed.
  const priceable = !agency && booking.status === 'CONFIRMED';
  const initialTotal = booking.totalMinor === null ? '' : lira(booking.totalMinor);

  const set = (key: keyof typeof fields) => (value: string) => {
    setFields((old) => ({ ...old, [key]: value }));
    setError(null);
  };
  function field(
    key: keyof typeof fields,
    label: string,
    maxLength: number,
    keyboardType: 'default' | 'phone-pad' | 'decimal-pad' | 'number-pad' = 'default',
    multiline = false,
  ) {
    return (
      <TextField isDisabled={busy}>
        <Label>{label}</Label>
        <Input
          testID={'edit-' + key}
          value={fields[key]}
          editable={!busy}
          maxLength={maxLength}
          keyboardType={keyboardType}
          multiline={multiline}
          style={multiline ? { minHeight: 96, textAlignVertical: 'top' } : undefined}
          onChangeText={set(key)}
        />
      </TextField>
    );
  }

  const save = async () => {
    if (sending.current || !booking) return;
    // Another day was picked but no start time on it yet: nothing would move, so ask for the time.
    if (day !== booking.start.slice(0, 10) && !start) return setError(t.pickTime);
    const units = Number(fields.units);
    const people = Number(fields.people);
    if (slotChanged && !(/^\d+$/.test(fields.units) && units >= 1 && units <= 1000))
      return setError(messages.errors.UNITS_REQUIRED!);
    if (!/^\d+$/.test(fields.people) || people < 1 || people > 10000) return setError(f.counts);
    const name = fields.name.trim();
    const phone = formatPhone(fields.phone);
    if (name.length < 2 || !phone) return setError(f.guestError);
    if (hasTransfer && fields.pickupPlace.trim().length < 2) return setError(f.pickupPlaceError);
    const totalChanged = priceable && fields.total.trim() !== initialTotal;
    const totalMinor = totalChanged ? priceMinor(fields.total) : null;
    if (totalChanged && (totalMinor === null || Number.isNaN(totalMinor))) return setError(f.amount);
    const body: Record<string, unknown> = {
      expectedVersion: booking.version,
      leadGuestName: name,
      leadGuestPhone: phone,
      notes: fields.notes.trim() || null,
      hasTransfer,
      pickupPlace: hasTransfer ? fields.pickupPlace.trim() : null,
      participants: people,
      ...(slotChanged ? { units } : {}),
      // The end shown with the new start: the server refuses it if the duration changed meanwhile (SLOT_CHANGED).
      ...(moved && start ? { start: start.start, end: start.end } : {}),
      // A typed total replaces the rate; otherwise a price per vehicle follows the new count.
      ...(totalChanged ? { unitPriceMinor: null, totalMinor } : {}),
    };
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api<Booking>(path, { method: 'PATCH', body });
      if (!result.ok) {
        setError(problemMessage(result.problem));
        if (['VERSION_MISMATCH', 'SLOT_CHANGED'].includes(result.problem.reason ?? '')) void load();
        return;
      }
      router.back();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen>
      <View className="flex-row items-center gap-3 py-3">
        <IconButton icon="back" label={messages.detail.back} testID="edit-back" onPress={() => router.back()} />
        <View className="flex-1">
          <Text className="text-lg font-semibold text-foreground" testID="booking-edit-title">
            {t.title}
          </Text>
          <Text className="text-xs text-muted">
            {messages.detail.title(booking.number)} · {booking.activityName}
          </Text>
        </View>
      </View>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 pb-16"
          showsVerticalScrollIndicator={false}
        >
          {agency && booking.status === 'CONFIRMED' && (
            <View className="flex-row gap-2 rounded-2xl border border-border bg-accent-soft p-3">
              <Icon name="bell" color={muted} size={18} />
              <Text className="flex-1 text-sm text-foreground">{t.changeHint}</Text>
            </View>
          )}
          <Section title={f.day}>
            <Text className="text-base font-medium text-foreground">{messages.dates.long(day)}</Text>
            <DateStrip
              today={today}
              value={day}
              back={0}
              count={90}
              onChange={(d) => {
                setDay(d);
                setStart(null);
                setError(null);
              }}
            />
          </Section>
          <Section title={f.time}>
            <Text className="text-xs text-muted">
              {t.current}: {messages.detail.when(booking.start, booking.end)}
            </Text>
            {slots === null ? (
              <Spinner />
            ) : (
              <View className="flex-row flex-wrap gap-2">
                {slots
                  .filter((s) => s.bookable || s.start === currentStart)
                  .map((s) => {
                    const chosen = s.start === chosenStart;
                    return (
                      <Pressable
                        key={s.start}
                        accessibilityRole="button"
                        accessibilityState={{ selected: chosen }}
                        testID={'edit-slot-' + s.start.slice(11, 16)}
                        disabled={busy}
                        onPress={() => {
                          setStart(s.start === currentStart ? null : s);
                          setError(null);
                        }}
                        className={`min-w-[30%] flex-1 items-center gap-0.5 rounded-xl border px-3 py-2.5 ${chosen ? 'border-accent bg-accent' : 'border-border bg-background-secondary'}`}
                      >
                        <Text
                          className={`text-base font-semibold ${chosen ? 'text-accent-foreground' : 'text-foreground'}`}
                        >
                          {s.start.slice(11, 16)}
                        </Text>
                        <Text className={`text-xs ${chosen ? 'text-accent-foreground' : 'text-success'}`}>
                          {f.available(s.remaining)}
                        </Text>
                      </Pressable>
                    );
                  })}
                {slots.length === 0 && <Text className="text-muted">{f.noSlots}</Text>}
              </View>
            )}
          </Section>
          <Section title={messages.detail.schedule}>
            <View className="flex-row gap-3">
              <View className="flex-1">{field('units', f.units, 4, 'number-pad')}</View>
              <View className="flex-1">{field('people', f.people, 5, 'number-pad')}</View>
            </View>
          </Section>
          <Section title={f.customer}>
            {field('name', f.guest, 120)}
            {field('phone', f.phone, 40, 'phone-pad')}
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-1">
                <Text className="text-sm font-medium text-foreground">{f.transfer}</Text>
                <Text className="text-xs text-muted">{f.transferHint}</Text>
              </View>
              <Switch isDisabled={busy} isSelected={hasTransfer} onSelectedChange={setHasTransfer} />
            </View>
            {hasTransfer && field('pickupPlace', f.pickupPlace, 200)}
          </Section>
          <Section title={f.description}>{field('notes', f.descriptionLabel, 2000, 'default', true)}</Section>
          {priceable && (
            <Section title={messages.detail.total}>
              {field('total', t.total, 18, 'decimal-pad')}
              <Text className="text-xs text-muted">{t.totalHint}</Text>
            </Section>
          )}
          {error && (
            <Text testID="edit-error" className="text-danger">
              {error}
            </Text>
          )}
          <Button testID="edit-save" size="lg" isDisabled={busy} onPress={() => void save()}>
            {asChange ? t.sendChange : t.save}
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
