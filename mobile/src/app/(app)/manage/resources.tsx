import { useRouter } from 'expo-router';
import { Button, Chip, Spinner, Switch, Text } from 'heroui-native';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, View } from 'react-native';
import { FormField } from '@/components/form-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { EmptyState, IconButton, IconTile, Section, SubHeader, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type PoolView } from '@/lib/manage';
import { useSession } from '@/lib/session';

const t = messages.manage.resources;

/** Resource pools (SPR-015-T011, web `/resources`): list with counts, and a new pool for `resource:manage`. */
export default function Resources() {
  const router = useRouter();
  const { me } = useSession();
  const canManage = !!me?.permissions.includes('resource:manage');
  const { data, error, refreshing, refresh } = useRead<{ data: PoolView[] }>('/resource-pools?archived=true');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ name: '', kind: '', quantity: '1', tracksUnits: false });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const muted = useToneColor('muted');

  const create = async () => {
    const quantity = Number(form.quantity);
    if (
      !form.name.trim() ||
      !form.kind.trim() ||
      (!form.tracksUnits && !(/^\d+$/.test(form.quantity) && quantity <= 10000))
    )
      return setFormError(messages.errors.VALIDATION_FAILED!);
    setBusy(true);
    setFormError(null);
    const result = await api<PoolView>('/resource-pools', {
      method: 'POST',
      body: {
        name: form.name.trim(),
        kind: form.kind.trim(),
        quantity: form.tracksUnits ? 0 : quantity,
        tracksUnits: form.tracksUnits,
      },
    });
    setBusy(false);
    if (!result.ok) return setFormError(problemMessage(result.problem));
    setCreating(false);
    setForm({ name: '', kind: '', quantity: '1', tracksUnits: false });
    router.push({ pathname: '/manage/pool/[id]', params: { id: result.data.id } });
  };

  return (
    <Screen>
      <SubHeader
        title={t.title}
        subtitle={t.subtitle}
        testID="resources-title"
        onBack={() => router.back()}
        action={
          canManage ? <IconButton icon="plus" label={t.create} onPress={() => setCreating((c) => !c)} /> : undefined
        }
      />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {data === null && !error ? (
          <Spinner />
        ) : (
          <FlatList
            data={data?.data ?? []}
            keyExtractor={(p) => p.id}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-3 pb-10"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
            ListHeaderComponent={
              <View className="gap-3">
                {error && <Text className="text-danger">{error}</Text>}
                {creating && (
                  <Section title={t.create}>
                    <FormField
                      label={t.name}
                      placeholder={t.namePlaceholder}
                      value={form.name}
                      onChange={(name) => setForm({ ...form, name })}
                      maxLength={100}
                      disabled={busy}
                    />
                    <FormField
                      label={t.kind}
                      placeholder={t.kindPlaceholder}
                      value={form.kind}
                      onChange={(kind) => setForm({ ...form, kind })}
                      maxLength={60}
                      disabled={busy}
                    />
                    <View className="flex-row items-center justify-between gap-3">
                      <View className="flex-1">
                        <Text className="text-sm font-medium text-foreground">{t.tracksUnits}</Text>
                        <Text className="text-xs text-muted">{t.tracksUnitsHint}</Text>
                      </View>
                      <Switch
                        isSelected={form.tracksUnits}
                        onSelectedChange={(tracksUnits) => setForm({ ...form, tracksUnits })}
                      />
                    </View>
                    {!form.tracksUnits && (
                      <FormField
                        label={t.quantity}
                        value={form.quantity}
                        onChange={(quantity) => setForm({ ...form, quantity })}
                        keyboardType="number-pad"
                        maxLength={5}
                        disabled={busy}
                      />
                    )}
                    {formError && <Text className="text-danger">{formError}</Text>}
                    <Button isDisabled={busy} onPress={() => void create()}>
                      {t.createSubmit}
                    </Button>
                  </Section>
                )}
              </View>
            }
            ListEmptyComponent={error ? undefined : <EmptyState icon="cube" title={t.empty} />}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/manage/pool/[id]', params: { id: item.id } })}
                className={`flex-row items-center gap-3 rounded-2xl border border-border bg-surface p-4 active:bg-surface-secondary ${item.archived ? 'opacity-60' : ''}`}
              >
                <IconTile name="cube" tone={item.archived ? 'default' : 'accent'} />
                <View className="flex-1 gap-1">
                  <Text className="text-base font-semibold text-foreground">{item.name}</Text>
                  <Text className="text-sm text-muted">
                    {item.kind} · {item.tracksUnits ? t.tracked(item.activeUnits) : t.untracked}
                  </Text>
                  {item.upcomingUnavailability > 0 && (
                    <Text className="text-xs text-warning">{t.unavailableCount(item.upcomingUnavailability)}</Text>
                  )}
                </View>
                {item.archived ? (
                  <Chip size="sm" variant="soft" color="default">
                    {t.archived}
                  </Chip>
                ) : (
                  <Text className="text-2xl font-semibold text-foreground">{item.quantity}</Text>
                )}
                <Icon name="chevronRight" color={muted} size={18} />
              </Pressable>
            )}
          />
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}
