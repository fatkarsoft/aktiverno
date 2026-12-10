import { uuid } from 'expo';
import { useRouter } from 'expo-router';
import { Button, Input, Label, Spinner, Text, TextField } from 'heroui-native';
import { useCallback, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { messages, problemMessage } from '@/i18n';
import { api, type ApiResult } from '@/lib/api';
import { bookingPayload, shiftDay, type GuestFields, type Slot } from '@/lib/booking-form';
import { todayInIstanbul } from '@/lib/config';
import { useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';
import { Screen } from './screen';

const t = messages.form;
type Choice = { id: string; name: string };
type Activity = Choice & { status: string };
const emptyFields: GuestFields = {
  units: '1',
  people: '1',
  name: '',
  phone: '',
  pickup: '',
  notes: '',
  reference: '',
  total: '',
};

function Options({
  path,
  kind,
  onPick,
}: {
  path: string;
  kind: 'providers' | 'activities' | 'offers';
  onPick: (item: Choice) => void;
}) {
  const load = useCallback(
    async (signal: AbortSignal): Promise<ApiResult<Choice[]>> => {
      if (kind === 'offers') {
        const result = await api<{ activities: Choice[] }>(path, { signal });
        return result.ok ? { ok: true, data: result.data.activities } : result;
      }
      if (kind === 'activities') {
        const result = await api<{ data: Activity[] }>(path, { signal });
        return result.ok ? { ok: true, data: result.data.data.filter((a) => a.status === 'ACTIVE') } : result;
      }
      const result = await api<{ data: Choice[] }>(path, { signal });
      return result.ok ? { ok: true, data: result.data.data } : result;
    },
    [kind, path],
  );
  const { data, error, refresh } = useBookingRead(load);
  return (
    <>
      <Text type="h4" testID="form-options">
        {kind === 'providers' ? t.provider : t.activity}
      </Text>
      {error ? (
        <>
          <Text className="text-danger">{error}</Text>
          <Button variant="outline" onPress={() => void refresh()}>
            {messages.retry}
          </Button>
        </>
      ) : data === null ? (
        <Spinner />
      ) : data.length === 0 ? (
        <Text>{t.none}</Text>
      ) : (
        data.map((item) => (
          <Button key={item.id} variant="outline" onPress={() => onPick(item)}>
            {item.name}
          </Button>
        ))
      )}
    </>
  );
}

function StartTimes({ path, onPick, canCreate }: { path: string; onPick: (slot: Slot) => void; canCreate: boolean }) {
  const load = useCallback((signal: AbortSignal) => api<{ data: Slot[] }>(path, { signal }), [path]);
  const { data, error, refresh } = useBookingRead(load);
  const available = data?.data.filter((s) => s.bookable && s.remaining > 0);
  return (
    <>
      <Text type="h4">{t.time}</Text>
      {error ? (
        <>
          <Text className="text-danger">{error}</Text>
          <Button variant="outline" onPress={() => void refresh()}>
            {messages.retry}
          </Button>
        </>
      ) : !available ? (
        <Spinner />
      ) : available.length === 0 ? (
        <Text>{t.noSlots}</Text>
      ) : (
        available.map((s) => (
          <Button
            key={s.start}
            variant="outline"
            testID={'slot-' + s.start.slice(11, 16)}
            isDisabled={!canCreate}
            onPress={() => onPick(s)}
          >
            {s.start.slice(11, 16)}–{s.end.slice(11, 16)} · {t.available(s.remaining)}
          </Button>
        ))
      )}
      {!canCreate && <Text>{t.readOnly}</Text>}
    </>
  );
}

export function BookingForm({ agency = false }: { agency?: boolean }) {
  const { me } = useSession();
  const router = useRouter();
  const [provider, setProvider] = useState<Choice | null>(null);
  const [activity, setActivity] = useState<Choice | null>(null);
  const [day, setDay] = useState(todayInIstanbul);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [fields, setFields] = useState(emptyFields);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ key: string; body: Record<string, unknown>; path: string } | null>(null);
  const inFlight = useRef(false);
  const base = agency && provider ? '/providers/' + encodeURIComponent(provider.id) : '';
  const today = todayInIstanbul();
  const canCreate = !!me?.permissions.includes('booking:create');
  const locked = busy || !!pending;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const top = () => scroll.current?.scrollTo({ y: 0, animated: false });
  const back = () => {
    setError(null);
    if (slot) setSlot(null);
    else if (activity) setActivity(null);
    else setProvider(null);
    top();
  };
  const submit = async () => {
    if (!slot || !activity || !canCreate || inFlight.current) return;
    const payload = bookingPayload(activity.id, slot, fields, agency);
    if (!payload.ok) {
      setError(t[payload.error]);
      return;
    }
    const request = pending ?? { key: uuid.v4(), body: payload.body, path: base + '/bookings' };
    inFlight.current = true;
    setBusy(true);
    setError(null);
    setPending(request);
    try {
      const result = await api<Booking>(request.path, {
        method: 'POST',
        idempotencyKey: request.key,
        body: request.body,
      });
      if (!result.ok) {
        if (result.problem.status === 0 || result.problem.status === 408 || result.problem.status >= 500) {
          setError(t.uncertain);
          return;
        }
        setPending(null);
        setError(problemMessage(result.problem));
        if (
          ['CAPACITY_EXCEEDED', 'SLOT_CHANGED', 'CUTOFF_PASSED', 'NOT_A_START_TIME', 'ACTIVITY_NOT_ACTIVE'].includes(
            result.problem.reason ?? '',
          )
        ) {
          setSlot(null);
          top();
        }
        return;
      }
      if (!result.data?.id) {
        setError(t.uncertain);
        return;
      }
      setPending(null);
      setSlot(null);
      setActivity(null);
      setProvider(null);
      setFields(emptyFields);
      setDay(todayInIstanbul());
      top();
      router.push({ pathname: '/booking/[id]', params: { id: result.data.id } });
    } catch {
      setError(t.uncertain);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  function field(
    key: keyof GuestFields,
    label: string,
    maxLength: number,
    keyboardType: 'default' | 'phone-pad' | 'decimal-pad' | 'number-pad' = 'default',
  ) {
    return (
      <TextField isDisabled={locked}>
        <Label>{label}</Label>
        <Input
          testID={'form-' + key}
          value={fields[key]}
          editable={!locked}
          maxLength={maxLength}
          keyboardType={keyboardType}
          onChangeText={(v) => setFields((old) => ({ ...old, [key]: v }))}
        />
      </TextField>
    );
  }
  return (
    <Screen>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 py-4 pb-12">
          <Text type="h3" testID="booking-form-title">
            {agency ? (provider ? t.requestTitle : messages.tabs.providers) : messages.tabs.newBooking}
          </Text>
          {(provider || activity) && (
            <Button variant="ghost" isDisabled={locked} onPress={back}>
              {t.back}
            </Button>
          )}
          {provider && <Text>{provider.name}</Text>}
          {activity && <Text type="h4">{activity.name}</Text>}
          {agency && !provider ? (
            <Options
              kind="providers"
              path="/providers"
              onPick={(p) => {
                setProvider(p);
                top();
              }}
            />
          ) : !activity ? (
            <Options
              key={base}
              kind={agency ? 'offers' : 'activities'}
              path={base + '/activities'}
              onPick={(a) => {
                setActivity(a);
                setDay(today);
                top();
              }}
            />
          ) : !slot ? (
            <>
              <Text type="h4">{t.day}</Text>
              <Text>{t.dayLabel(day)}</Text>
              <View className="flex-row gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  isDisabled={day <= today}
                  onPress={() => {
                    setDay(shiftDay(day, -1));
                    setError(null);
                  }}
                >
                  {t.previous}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  testID="form-next-day"
                  isDisabled={day >= shiftDay(today, 90)}
                  onPress={() => {
                    setDay(shiftDay(day, 1));
                    setError(null);
                  }}
                >
                  {t.next}
                </Button>
              </View>
              <StartTimes
                key={day}
                path={base + '/activities/' + encodeURIComponent(activity.id) + '/availability/slots?date=' + day}
                canCreate={canCreate}
                onPick={(s) => {
                  setSlot(s);
                  setError(null);
                  top();
                }}
              />
            </>
          ) : (
            <>
              <Text>
                {messages.detail.when(slot.start, slot.end)} · {t.available(slot.remaining)}
              </Text>
              {field('units', t.units, 4, 'number-pad')}
              {field('people', t.people, 5, 'number-pad')}
              {field('name', t.guest, 120)}
              {field('phone', t.phone, 40, 'phone-pad')}
              {field('pickup', t.pickup, 500)}
              {field('notes', t.notes, 2000)}
              {agency ? field('reference', t.reference, 60) : field('total', t.total, 18, 'decimal-pad')}
            </>
          )}
          {error && (
            <Text testID="form-error" className="text-danger">
              {error}
            </Text>
          )}
          {slot && (
            <Button testID="form-submit" isDisabled={busy || !canCreate} onPress={() => void submit()}>
              {pending ? messages.retry : agency ? t.request : t.create}
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
