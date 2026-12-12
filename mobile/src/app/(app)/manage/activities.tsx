import { useRouter } from 'expo-router';
import { Button, Chip, Spinner, Text } from 'heroui-native';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, View } from 'react-native';
import { FormField } from '@/components/form-field';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { EmptyState, IconButton, IconTile, Section, SubHeader, useToneColor } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type ActivityView } from '@/lib/manage';
import { useSession } from '@/lib/session';

const t = messages.manage.activities;
const STATUS_COLOR = { DRAFT: 'default', ACTIVE: 'success', ARCHIVED: 'warning' } as const;

/** Activities (SPR-015-T011, web `/activities`): list, and a new activity for `activity:manage`. */
export default function Activities() {
  const router = useRouter();
  const { me } = useSession();
  const canManage = !!me?.permissions.includes('activity:manage');
  const { data, error, refreshing, refresh } = useRead<{ data: ActivityView[] }>('/activities');
  const [creating, setCreating] = useState(false);
  const [type, setType] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const muted = useToneColor('muted');

  const create = async () => {
    if (!type.trim() || !name.trim()) return setFormError(messages.errors.VALIDATION_FAILED!);
    setBusy(true);
    setFormError(null);
    const result = await api<ActivityView>('/activities', {
      method: 'POST',
      body: { type: type.trim(), name: name.trim() },
    });
    setBusy(false);
    if (!result.ok) return setFormError(problemMessage(result.problem));
    setCreating(false);
    setType('');
    setName('');
    router.push({ pathname: '/manage/activity/[id]', params: { id: result.data.id } });
  };

  return (
    <Screen>
      <SubHeader
        title={t.title}
        subtitle={t.subtitle}
        testID="activities-title"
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
            keyExtractor={(a) => a.id}
            keyboardShouldPersistTaps="handled"
            contentContainerClassName="gap-3 pb-10"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
            ListHeaderComponent={
              <View className="gap-3">
                {error && <Text className="text-danger">{error}</Text>}
                {creating && (
                  <Section title={t.create}>
                    <FormField
                      label={t.type}
                      placeholder={t.typePlaceholder}
                      value={type}
                      onChange={setType}
                      maxLength={60}
                      disabled={busy}
                    />
                    <FormField label={t.name} value={name} onChange={setName} maxLength={120} disabled={busy} />
                    {formError && <Text className="text-danger">{formError}</Text>}
                    <Button isDisabled={busy} onPress={() => void create()}>
                      {t.createSubmit}
                    </Button>
                  </Section>
                )}
              </View>
            }
            ListEmptyComponent={error ? undefined : <EmptyState icon="ticket" title={t.empty} />}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/manage/activity/[id]', params: { id: item.id } })}
                className="flex-row items-center gap-3 rounded-2xl border border-border bg-surface p-4 active:bg-surface-secondary"
              >
                <IconTile name="ticket" tone={item.status === 'ACTIVE' ? 'success' : 'default'} />
                <View className="flex-1 gap-1">
                  <Text className="text-base font-semibold text-foreground">{item.name}</Text>
                  <Text className="text-sm text-muted">
                    {item.type} · {t.duration(item.durationMinutes)}
                  </Text>
                </View>
                <Chip size="sm" variant="soft" color={STATUS_COLOR[item.status]}>
                  {t.status[item.status]}
                </Chip>
                <Icon name="chevronRight" color={muted} size={18} />
              </Pressable>
            )}
          />
        )}
      </KeyboardAvoidingView>
    </Screen>
  );
}
