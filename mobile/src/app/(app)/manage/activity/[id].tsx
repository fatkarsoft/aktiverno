import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Chip, Spinner, Text } from 'heroui-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, TextInput, View } from 'react-native';
import { FormField } from '@/components/form-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { Section, SubHeader, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type ActivityDetail, type OpeningRange, type PoolView } from '@/lib/manage';
import { hoursValid } from '@/lib/manage-format';
import { useSession } from '@/lib/session';

const t = messages.manage.activities;
const STATUS_COLOR = { DRAFT: 'default', ACTIVE: 'success', ARCHIVED: 'warning' } as const;

function TimeBox({
  value,
  onChange,
  label,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  disabled: boolean;
}) {
  return (
    <TextInput
      accessibilityLabel={label}
      value={value}
      editable={!disabled}
      onChangeText={onChange}
      maxLength={5}
      keyboardType="numbers-and-punctuation"
      placeholder="09:00"
      className="w-20 rounded-lg border border-border bg-surface px-2 py-2 text-center text-base text-foreground"
      style={{ fontFamily: 'Inter_500Medium' }}
    />
  );
}

/** One activity (SPR-015-T011, web `/activities/{id}`): details, duration, opening hours, sold pool and status. */
export default function ActivityScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const canManage = !!me?.permissions.includes('activity:manage');
  const path = '/activities/' + encodeURIComponent(id);
  const { data, error, refreshing, refresh, acceptWrite } = useRead<ActivityDetail>(path);
  const pools = useRead<{ data: PoolView[] }>(canManage ? '/resource-pools' : null);
  const [form, setForm] = useState<{ type: string; name: string; description: string; duration: string } | null>(null);
  const [hours, setHours] = useState<OpeningRange[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const danger = useToneColor('danger');
  const accent = useToneColor('accent');

  // Fill the form from the server, again after each save.
  useEffect(() => {
    if (!data) return;
    const a = data.activity;
    setForm({ type: a.type, name: a.name, description: a.description ?? '', duration: String(a.durationMinutes) });
    setHours(a.openingHours);
  }, [data]);

  const send = async (url: string, method: string, body: object) => {
    setBusy(true);
    setMessage(null);
    const result = await api<ActivityDetail>(url, { method, body });
    setBusy(false);
    if (!result.ok) {
      setMessage({ text: problemMessage(result.problem), ok: false });
      return;
    }
    acceptWrite(result.data);
    setMessage({ text: messages.manage.saved, ok: true });
  };

  const save = () => {
    if (!form) return;
    const duration = Number(form.duration);
    if (!form.type.trim() || !form.name.trim() || !/^\d+$/.test(form.duration) || duration < 5)
      return setMessage({ text: messages.errors.VALIDATION_FAILED!, ok: false });
    if (!hoursValid(hours)) return setMessage({ text: t.timeError, ok: false });
    void send(path, 'PATCH', {
      type: form.type.trim(),
      name: form.name.trim(),
      description: form.description.trim() || null,
      durationMinutes: duration,
      openingHours: hours,
    });
  };

  if (!data || !form) {
    return (
      <Screen>
        <SubHeader title={t.title} onBack={() => router.back()} />
        {error ? <Text className="text-danger">{error}</Text> : <Spinner />}
      </Screen>
    );
  }
  const a = data.activity;
  const disabled = busy || !canManage;
  const setRange = (index: number, patch: Partial<OpeningRange>) =>
    setHours((old) => old.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  return (
    <Screen>
      <SubHeader
        title={a.name}
        subtitle={`${a.type} · ${t.duration(a.durationMinutes)}`}
        testID="activity-title"
        onBack={() => router.back()}
        action={
          <Chip size="sm" variant="soft" color={STATUS_COLOR[a.status]}>
            {t.status[a.status]}
          </Chip>
        }
      />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 pb-16"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
        >
          {data.readiness.length > 0 ? (
            <View className="gap-1.5 rounded-2xl border border-warning bg-warning-soft p-4">
              <Text className="text-sm font-semibold text-foreground">{t.readiness}</Text>
              {data.readiness.map((issue) => (
                <Text key={issue} className="text-sm text-foreground">
                  • {t.issues[issue]}
                </Text>
              ))}
            </View>
          ) : (
            a.status !== 'ACTIVE' && (
              <View className="rounded-2xl border border-success bg-success-soft p-4">
                <Text className="text-sm text-foreground">{t.ready}</Text>
              </View>
            )
          )}
          {canManage && (
            <View className="flex-row flex-wrap gap-2">
              {a.status === 'DRAFT' && (
                <Button
                  className="flex-1"
                  isDisabled={busy || data.readiness.length > 0}
                  onPress={() => void send(path + '/status', 'POST', { status: 'ACTIVE' })}
                >
                  {t.activate}
                </Button>
              )}
              {a.status === 'ACTIVE' && (
                <Button
                  className="flex-1"
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => void send(path + '/status', 'POST', { status: 'DRAFT' })}
                >
                  {t.deactivate}
                </Button>
              )}
              {a.status === 'DRAFT' && (
                <Button
                  variant="ghost"
                  isDisabled={busy}
                  onPress={() => void send(path + '/status', 'POST', { status: 'ARCHIVED' })}
                >
                  {t.archive}
                </Button>
              )}
              {a.status === 'ARCHIVED' && (
                <Button
                  className="flex-1"
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => void send(path + '/status', 'POST', { status: 'DRAFT' })}
                >
                  {t.restore}
                </Button>
              )}
            </View>
          )}
          {message && <Text className={message.ok ? 'text-success' : 'text-danger'}>{message.text}</Text>}
          <Section title={t.general}>
            <FormField
              label={t.type}
              value={form.type}
              onChange={(type) => setForm({ ...form, type })}
              maxLength={60}
              disabled={disabled}
            />
            <FormField
              label={t.name}
              value={form.name}
              onChange={(name) => setForm({ ...form, name })}
              maxLength={120}
              disabled={disabled}
            />
            <FormField
              label={t.description}
              value={form.description}
              onChange={(description) => setForm({ ...form, description })}
              maxLength={4000}
              multiline
              disabled={disabled}
            />
            <FormField
              label={t.durationLabel}
              value={form.duration}
              onChange={(duration) => setForm({ ...form, duration })}
              maxLength={4}
              keyboardType="number-pad"
              disabled={disabled}
            />
            <Text className="text-xs text-muted">{t.cutoffs(a.bookingCutoffMinutes, a.cancellationCutoffMinutes)}</Text>
          </Section>
          <Section title={t.hours}>
            <Text className="text-xs text-muted">{t.hoursHint}</Text>
            {[1, 2, 3, 4, 5, 6, 7].map((day) => {
              const ranges = hours.map((r, index) => ({ r, index })).filter(({ r }) => r.weekday === day);
              return (
                <View key={day} className="gap-2 border-t border-border pt-3">
                  <View className="flex-row items-center justify-between">
                    <Text className="text-sm font-semibold text-foreground">{t.weekdays[day - 1]}</Text>
                    {ranges.length === 0 && <Text className="text-sm text-muted">{t.closed}</Text>}
                  </View>
                  {ranges.map(({ r, index }) => (
                    <View key={index} className="flex-row items-center gap-2">
                      <TimeBox
                        label={t.open}
                        value={r.open}
                        disabled={disabled}
                        onChange={(open) => setRange(index, { open })}
                      />
                      <Text className="text-muted">–</Text>
                      <TimeBox
                        label={t.close}
                        value={r.close}
                        disabled={disabled}
                        onChange={(close) => setRange(index, { close })}
                      />
                      <View className="flex-1" />
                      {canManage && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={messages.manage.delete}
                          hitSlop={8}
                          disabled={busy}
                          onPress={() => setHours((old) => old.filter((_, i) => i !== index))}
                        >
                          <Icon name="x" color={danger} size={20} />
                        </Pressable>
                      )}
                    </View>
                  ))}
                  {canManage && ranges.length < 4 && (
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => setHours((old) => [...old, { weekday: day, open: '09:00', close: '18:00' }])}
                      className="flex-row items-center gap-1.5 self-start"
                    >
                      <Icon name="plus" color={accent} size={16} />
                      <Text className="text-sm font-medium text-accent">{t.addRange}</Text>
                    </Pressable>
                  )}
                </View>
              );
            })}
          </Section>
          {canManage && (
            <Button size="lg" testID="activity-save" isDisabled={busy} onPress={save}>
              {messages.manage.save}
            </Button>
          )}
          <Section title={t.pool}>
            <Text className="text-xs text-muted">{t.poolHint}</Text>
            <Text className="text-base font-medium text-foreground">
              {data.pool ? `${data.pool.poolName} · ${data.pool.quantity}` : t.noPool}
            </Text>
            {canManage &&
              (pools.data && pools.data.data.filter((p) => !p.archived).length === 0 ? (
                <Text className="text-sm text-muted">{t.noPools}</Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {(pools.data?.data ?? [])
                    .filter((p) => !p.archived)
                    .map((p) => {
                      const chosen = data.pool?.poolId === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: chosen }}
                          disabled={busy || chosen}
                          onPress={() => void send(path + '/pool', 'PUT', { poolId: p.id })}
                          className={`rounded-full border px-3.5 py-2 ${chosen ? 'border-accent bg-accent' : 'border-border bg-surface'}`}
                        >
                          <Text
                            className={`text-sm font-medium ${chosen ? 'text-accent-foreground' : 'text-foreground'}`}
                          >
                            {p.name} · {p.quantity}
                          </Text>
                        </Pressable>
                      );
                    })}
                </View>
              ))}
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
