import { uuid } from 'expo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Description, Input, Label, Spinner, Switch, Text, TextField } from 'heroui-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { messages, problemMessage } from '@/i18n';
import { api, type ApiResult } from '@/lib/api';
import { bookingPayload, ridersRange, shiftDay, type GuestFields, type Slot } from '@/lib/booking-form';
import { formatPhone } from '@/lib/phone';
import { todayInIstanbul } from '@/lib/config';
import { useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';
import { DateStrip } from './date-strip';
import { Icon } from './icon';
import { Screen } from './screen';
import { EmptyState, ListRow, PageHeader, Section, useToneColor } from './ui';

const t = messages.form;
/** A provider or an activity; activities carry their type (ATV people rule). */
type Choice = { id: string; name: string; type?: string };
type Activity = Choice & { status: string };
const emptyFields: GuestFields = {
  units: '1',
  people: '1',
  name: '',
  phone: '',
  notes: '',
  hasTransfer: false,
  pickupPlace: '',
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
    <Section title={kind === 'providers' ? t.provider : t.activity} flush>
      <View testID="form-options" />
      {error ? (
        <View className="gap-3 p-4">
          <Text className="text-danger">{error}</Text>
          <Button variant="outline" onPress={() => void refresh()}>
            {messages.retry}
          </Button>
        </View>
      ) : data === null ? (
        <View className="items-center p-6">
          <Spinner />
        </View>
      ) : data.length === 0 ? (
        <EmptyState icon="inbox" title={t.none} />
      ) : (
        data.map((item, i) => (
          <ListRow
            key={item.id}
            icon={kind === 'providers' ? 'building' : 'ticket'}
            title={item.name}
            last={i === data.length - 1}
            onPress={() => onPick(item)}
          />
        ))
      )}
    </Section>
  );
}

function StartTimes({ path, onPick, canCreate }: { path: string; onPick: (slot: Slot) => void; canCreate: boolean }) {
  const load = useCallback((signal: AbortSignal) => api<{ data: Slot[] }>(path, { signal }), [path]);
  const { data, error, refresh } = useBookingRead(load);
  const available = data?.data.filter((s) => s.bookable && s.remaining > 0);
  return (
    <Section title={t.time}>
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
        <Text className="text-muted">{t.noSlots}</Text>
      ) : (
        <View className="flex-row flex-wrap gap-2">
          {available.map((s) => (
            <Pressable
              key={s.start}
              accessibilityRole="button"
              testID={'slot-' + s.start.slice(11, 16)}
              disabled={!canCreate}
              onPress={() => onPick(s)}
              className={`min-w-[30%] flex-1 items-center gap-0.5 rounded-xl border border-border bg-background-secondary px-3 py-2.5 active:bg-accent-soft ${canCreate ? '' : 'opacity-50'}`}
            >
              <Text className="text-base font-semibold text-foreground">{s.start.slice(11, 16)}</Text>
              <Text className="text-xs text-success">{t.available(s.remaining)}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!canCreate && <Text className="text-muted">{t.readOnly}</Text>}
    </Section>
  );
}

/** One chosen step of the wizard (provider, activity, time), tappable to go back to it. */
function Picked({
  label,
  value,
  onPress,
  disabled,
}: {
  label: string;
  value: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const muted = useToneColor('muted');
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 active:bg-surface-secondary"
    >
      <Icon name="checkCircle" color={useToneColor('success')} size={20} />
      <View className="flex-1">
        <Text className="text-xs text-muted">{label}</Text>
        <Text className="text-base font-medium text-foreground">{value}</Text>
      </View>
      <Icon name="edit" color={muted} size={18} />
    </Pressable>
  );
}

export function BookingForm({ agency = false }: { agency?: boolean }) {
  const { me } = useSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ providerId?: string; providerName?: string }>();
  const [provider, setProvider] = useState<Choice | null>(null);
  // Opened from a provider's page (agencies): start at that provider's activities. Ignored while a request is being
  // sent or awaits a retry, so the retry keeps sending what the screen shows.
  const lockedRef = useRef(false);
  useEffect(() => {
    if (lockedRef.current) return;
    if (agency && params.providerId && params.providerName) {
      setProvider({ id: params.providerId, name: params.providerName });
      setActivity(null);
      setSlot(null);
    }
  }, [agency, params.providerId, params.providerName]);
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
  lockedRef.current = locked;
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
    const payload = bookingPayload(activity.id, slot, fields, agency, activity.type ?? '');
    if (!payload.ok) {
      setError(payload.error === 'riders' ? t.riders(payload.riders, Number(fields.units)) : t[payload.error]);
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
  type TextKey = Exclude<keyof GuestFields, 'hasTransfer'>;
  function field(
    key: TextKey,
    label: string,
    maxLength: number,
    keyboardType: 'default' | 'phone-pad' | 'decimal-pad' | 'number-pad' = 'default',
    options: { multiline?: boolean; placeholder?: string; hint?: string | null; onBlur?: () => void } = {},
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
          multiline={options.multiline}
          numberOfLines={options.multiline ? 4 : undefined}
          placeholder={options.placeholder}
          onBlur={options.onBlur}
          style={options.multiline ? { minHeight: 96, textAlignVertical: 'top' } : undefined}
          onChangeText={(v) => setFields((old) => ({ ...old, [key]: v }))}
        />
        {options.hint ? <Description>{options.hint}</Description> : null}
      </TextField>
    );
  }
  const riders = ridersRange(activity?.type ?? '', Number(fields.units) || 0);
  const phoneInvalid = fields.phone.trim() !== '' && !formatPhone(fields.phone);
  return (
    <Screen>
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-4 pb-32">
          <PageHeader testID="booking-form-title" title={agency ? t.requestTitle : messages.tabs.newBooking} />
          {provider && (
            <Picked
              label={messages.detail.provider}
              value={provider.name}
              disabled={locked}
              onPress={() => {
                setSlot(null);
                setActivity(null);
                setProvider(null);
                setError(null);
              }}
            />
          )}
          {activity && (
            <Picked
              label={messages.detail.activity}
              value={activity.name}
              disabled={locked}
              onPress={() => {
                setSlot(null);
                setActivity(null);
                setError(null);
              }}
            />
          )}
          {slot && (
            <Picked
              label={messages.detail.time}
              value={messages.detail.when(slot.start, slot.end)}
              disabled={locked}
              onPress={back}
            />
          )}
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
              <Section title={t.day}>
                <Text className="text-base font-medium text-foreground">{messages.dates.long(day)}</Text>
                <DateStrip
                  today={today}
                  value={day}
                  back={0}
                  count={30}
                  onChange={(d) => {
                    setDay(d);
                    setError(null);
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  testID="form-next-day"
                  isDisabled={day >= shiftDay(today, 90)}
                  onPress={() => {
                    setDay(shiftDay(day, 1));
                    setError(null);
                  }}
                >
                  {t.next}
                </Button>
              </Section>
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
              <Section title={messages.detail.schedule}>
                <Text className="text-sm text-success">{t.available(slot.remaining)}</Text>
                <View className="flex-row gap-3">
                  <View className="flex-1">{field('units', t.units, 4, 'number-pad')}</View>
                  <View className="flex-1">
                    {field('people', t.people, 5, 'number-pad', { hint: riders ? t.ridersHint(riders) : null })}
                  </View>
                </View>
              </Section>
              <Section title={t.customer}>
                {field('name', t.guest, 120)}
                {field('phone', t.phone, 40, 'phone-pad', {
                  placeholder: '0555 111 22 33',
                  hint: phoneInvalid ? t.phoneHint : null,
                  onBlur: () => setFields((old) => ({ ...old, phone: formatPhone(old.phone) ?? old.phone })),
                })}
                <View className="flex-row items-center justify-between gap-3">
                  <View className="flex-1">
                    <Text className="text-sm font-medium text-foreground">{t.transfer}</Text>
                    <Text className="text-xs text-muted">{t.transferHint}</Text>
                  </View>
                  <Switch
                    testID="form-transfer"
                    isDisabled={locked}
                    isSelected={fields.hasTransfer}
                    onSelectedChange={(hasTransfer) => setFields((old) => ({ ...old, hasTransfer }))}
                  />
                </View>
                {fields.hasTransfer &&
                  field('pickupPlace', t.pickupPlace, 200, 'default', { placeholder: t.pickupPlacePlaceholder })}
              </Section>
              <Section title={t.description}>
                {field('notes', t.descriptionLabel, 2000, 'default', {
                  multiline: true,
                  placeholder: t.descriptionPlaceholder,
                })}
                {!agency && field('total', t.total, 18, 'decimal-pad')}
              </Section>
            </>
          )}
          {error && (
            <Text testID="form-error" className="text-danger">
              {error}
            </Text>
          )}
          {slot && (
            <Button testID="form-submit" size="lg" isDisabled={busy || !canCreate} onPress={() => void submit()}>
              {pending ? messages.retry : agency ? t.request : t.create}
            </Button>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
