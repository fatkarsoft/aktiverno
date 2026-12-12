import { useLocalSearchParams, useRouter } from 'expo-router';
import { Button, Spinner, Text } from 'heroui-native';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { ChipRow, EmptyState, Section, SubHeader, useToneColor } from '@/components/ui';
import { FormField } from '@/components/form-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type PoolView, type UnavailabilityView, type UnitView } from '@/lib/manage';
import { turkishFromWall, wallFromTurkish } from '@/lib/manage-format';
import { useSession } from '@/lib/session';

const t = messages.manage.resources;
type Reason = UnavailabilityView['reason'];

/**
 * One resource pool (SPR-015-T011, web `/resources/{id}`): name, kind, quantity and archive (`resource:manage`), its
 * tracked units, and windows when resources are unavailable (`resource-unavailability:manage`).
 */
export default function PoolScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me } = useSession();
  const perms = me?.permissions ?? [];
  const canManage = perms.includes('resource:manage');
  const canWindows = perms.includes('resource-unavailability:manage');
  const path = '/resource-pools/' + encodeURIComponent(id);
  const pool = useRead<PoolView>(path);
  const units = useRead<{ data: UnitView[] }>(pool.data?.tracksUnits ? path + '/units' : null);
  const windows = useRead<{ data: UnavailabilityView[] }>(
    '/resource-unavailabilities?poolId=' + encodeURIComponent(id),
  );
  const [form, setForm] = useState({ name: '', kind: '', quantity: '' });
  const [unit, setUnit] = useState({ code: '', name: '' });
  const [win, setWin] = useState({
    start: '',
    end: '',
    quantity: '1',
    unitId: '',
    reason: 'MAINTENANCE' as Reason,
    note: '',
  });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const danger = useToneColor('danger');

  useEffect(() => {
    if (pool.data) setForm({ name: pool.data.name, kind: pool.data.kind, quantity: String(pool.data.quantity) });
  }, [pool.data]);

  /** One write; afterwards every list is read again. */
  const send = async (url: string, method: string, body?: object) => {
    setBusy(true);
    setMessage(null);
    const result = await api<unknown>(url, { method, body });
    setBusy(false);
    if (!result.ok) {
      setMessage({ text: problemMessage(result.problem), ok: false });
      return false;
    }
    setMessage({ text: messages.manage.saved, ok: true });
    await Promise.all([pool.refresh(), units.refresh(), windows.refresh()]);
    return true;
  };

  const p = pool.data;
  if (!p) {
    return (
      <Screen>
        <SubHeader title={t.title} onBack={() => router.back()} />
        {pool.error ? <Text className="text-danger">{pool.error}</Text> : <Spinner />}
      </Screen>
    );
  }
  const savePool = () => {
    const quantity = Number(form.quantity);
    if (!form.name.trim() || !form.kind.trim() || (!p.tracksUnits && !/^\d+$/.test(form.quantity)))
      return setMessage({ text: messages.errors.VALIDATION_FAILED!, ok: false });
    void send(path, 'PATCH', {
      name: form.name.trim(),
      kind: form.kind.trim(),
      ...(p.tracksUnits ? {} : { quantity }),
    });
  };
  const addUnit = async () => {
    if (!unit.code.trim()) return setMessage({ text: messages.errors.VALIDATION_FAILED!, ok: false });
    if (await send(path + '/units', 'POST', { code: unit.code.trim(), name: unit.name.trim() || null }))
      setUnit({ code: '', name: '' });
  };
  const addWindow = async () => {
    const startsAt = wallFromTurkish(win.start);
    const endsAt = wallFromTurkish(win.end);
    if (!startsAt || !endsAt || endsAt <= startsAt) return setMessage({ text: t.dateError, ok: false });
    const quantity = Number(win.quantity);
    if (!win.unitId && !(/^\d+$/.test(win.quantity) && quantity >= 1))
      return setMessage({ text: messages.errors.VALIDATION_FAILED!, ok: false });
    const ok = await send('/resource-unavailabilities', 'POST', {
      poolId: p.id,
      ...(win.unitId ? { unitId: win.unitId } : { quantity }),
      startsAt,
      endsAt,
      reason: win.reason,
      note: win.note.trim() || null,
    });
    if (ok) {
      setAdding(false);
      setWin({ start: '', end: '', quantity: '1', unitId: '', reason: 'MAINTENANCE', note: '' });
    }
  };
  const activeUnits = (units.data?.data ?? []).filter((u) => u.status === 'ACTIVE');

  return (
    <Screen>
      <SubHeader
        title={p.name}
        subtitle={`${p.kind} · ${p.quantity}`}
        testID="pool-title"
        onBack={() => router.back()}
      />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-5 pb-16"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={pool.refreshing} onRefresh={() => void pool.refresh()} />}
        >
          {message && <Text className={message.ok ? 'text-success' : 'text-danger'}>{message.text}</Text>}
          <Section title={messages.manage.activities.general}>
            <FormField
              label={t.name}
              value={form.name}
              onChange={(name) => setForm({ ...form, name })}
              maxLength={100}
              disabled={busy || !canManage}
            />
            <FormField
              label={t.kind}
              value={form.kind}
              onChange={(kind) => setForm({ ...form, kind })}
              maxLength={60}
              disabled={busy || !canManage}
            />
            {p.tracksUnits ? (
              <Text className="text-xs text-muted">{t.quantityFromUnits}</Text>
            ) : (
              <FormField
                label={t.quantity}
                value={form.quantity}
                onChange={(quantity) => setForm({ ...form, quantity })}
                keyboardType="number-pad"
                maxLength={5}
                disabled={busy || !canManage}
              />
            )}
            {canManage && (
              <View className="flex-row gap-2">
                <Button className="flex-1" isDisabled={busy} onPress={savePool}>
                  {messages.manage.save}
                </Button>
                <Button
                  variant="outline"
                  isDisabled={busy}
                  onPress={() => void send(path, 'PATCH', { archived: !p.archived })}
                >
                  {p.archived ? t.unarchive : t.archive}
                </Button>
              </View>
            )}
          </Section>
          {p.tracksUnits && (
            <Section title={t.units} flush>
              {(units.data?.data ?? []).length === 0 ? (
                <EmptyState icon="cube" title={t.noUnits} />
              ) : (
                (units.data?.data ?? []).map((u) => (
                  <View key={u.id} className="flex-row items-center gap-3 border-b border-border px-4 py-3">
                    <View className="flex-1">
                      <Text
                        className={`text-base font-medium ${u.status === 'ACTIVE' ? 'text-foreground' : 'text-muted line-through'}`}
                      >
                        {u.code}
                      </Text>
                      {u.name ? <Text className="text-xs text-muted">{u.name}</Text> : null}
                    </View>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={busy}
                        onPress={() =>
                          void send('/resource-units/' + encodeURIComponent(u.id), 'PATCH', {
                            status: u.status === 'ACTIVE' ? 'RETIRED' : 'ACTIVE',
                          })
                        }
                      >
                        {u.status === 'ACTIVE' ? t.retire : t.reactivate}
                      </Button>
                    )}
                  </View>
                ))
              )}
              {canManage && (
                <View className="gap-3 p-4">
                  <FormField
                    label={t.unitCode}
                    value={unit.code}
                    onChange={(code) => setUnit({ ...unit, code })}
                    maxLength={40}
                    disabled={busy}
                  />
                  <FormField
                    label={t.unitName}
                    value={unit.name}
                    onChange={(name) => setUnit({ ...unit, name })}
                    maxLength={100}
                    disabled={busy}
                  />
                  <Button variant="outline" isDisabled={busy} onPress={() => void addUnit()}>
                    {t.addUnit}
                  </Button>
                </View>
              )}
            </Section>
          )}
          <Section title={t.unavailability}>
            <Text className="text-xs text-muted">{t.unavailabilityHint}</Text>
            {(windows.data?.data ?? []).length === 0 && <Text className="text-sm text-muted">{t.noWindows}</Text>}
            {(windows.data?.data ?? []).map((w) => (
              <View key={w.id} className="flex-row items-start gap-3 border-t border-border pt-3">
                <View className="flex-1 gap-0.5">
                  <Text className="text-sm font-medium text-foreground">
                    {turkishFromWall(w.startsAt)} – {turkishFromWall(w.endsAt)}
                  </Text>
                  <Text className="text-xs text-muted">
                    {t.reasons[w.reason]} · {w.unitCode ?? `${w.quantity} ${t.quantity.toLocaleLowerCase('tr-TR')}`}
                    {w.note ? ` · ${w.note}` : ''}
                  </Text>
                </View>
                {canWindows && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={messages.manage.delete}
                    hitSlop={8}
                    disabled={busy}
                    onPress={() =>
                      Alert.alert(t.deleteWindow, undefined, [
                        { text: messages.manage.cancel, style: 'cancel' },
                        {
                          text: messages.manage.delete,
                          style: 'destructive',
                          onPress: () => void send('/resource-unavailabilities/' + encodeURIComponent(w.id), 'DELETE'),
                        },
                      ])
                    }
                  >
                    <Icon name="x" color={danger} size={20} />
                  </Pressable>
                )}
              </View>
            ))}
            {canWindows && !adding && (
              <Button variant="outline" isDisabled={busy || p.archived} onPress={() => setAdding(true)}>
                {t.addWindow}
              </Button>
            )}
            {canWindows && adding && (
              <View className="gap-3 border-t border-border pt-3">
                <FormField
                  label={t.start}
                  placeholder="13.12.2026 09:00"
                  value={win.start}
                  onChange={(start) => setWin({ ...win, start })}
                  maxLength={16}
                  disabled={busy}
                />
                <FormField
                  label={t.end}
                  placeholder="13.12.2026 18:00"
                  value={win.end}
                  onChange={(end) => setWin({ ...win, end })}
                  maxLength={16}
                  disabled={busy}
                />
                {p.tracksUnits && activeUnits.length > 0 && (
                  <ChipRow
                    options={[
                      { value: '', label: t.anyUnit },
                      ...activeUnits.map((u) => ({ value: u.id, label: u.code })),
                    ]}
                    value={win.unitId}
                    onChange={(unitId) => setWin({ ...win, unitId })}
                  />
                )}
                {!win.unitId && (
                  <FormField
                    label={t.quantity}
                    value={win.quantity}
                    onChange={(quantity) => setWin({ ...win, quantity })}
                    keyboardType="number-pad"
                    maxLength={5}
                    disabled={busy}
                  />
                )}
                <Text className="text-sm font-medium text-foreground">{t.reason}</Text>
                <ChipRow
                  options={(['MAINTENANCE', 'BREAKDOWN', 'OTHER'] as const).map((r) => ({
                    value: r,
                    label: t.reasons[r]!,
                  }))}
                  value={win.reason}
                  onChange={(reason) => setWin({ ...win, reason })}
                />
                <FormField
                  label={t.note}
                  value={win.note}
                  onChange={(note) => setWin({ ...win, note })}
                  maxLength={500}
                  disabled={busy}
                />
                <View className="flex-row gap-2">
                  <Button className="flex-1" variant="outline" isDisabled={busy} onPress={() => setAdding(false)}>
                    {messages.manage.cancel}
                  </Button>
                  <Button className="flex-1" isDisabled={busy} onPress={() => void addWindow()}>
                    {messages.manage.add}
                  </Button>
                </View>
              </View>
            )}
          </Section>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
