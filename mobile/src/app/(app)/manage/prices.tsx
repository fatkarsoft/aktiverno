import { useRouter } from 'expo-router';
import { Button, Spinner, Text } from 'heroui-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { FormField } from '@/components/form-field';
import { Screen } from '@/components/screen';
import { ChipRow, EmptyState, ListRow, Section, SubHeader } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { minorInput, priceMinor } from '@/lib/booking-form';
import { useRead, type ActivityView } from '@/lib/manage';
import { useSession } from '@/lib/session';
import type { AgencyPrice, AgencySummary } from '@/lib/types';

const t = messages.manage.prices;

/** Price definitions (FR-PRC-05, web `/settings/prices`): a default price per vehicle for an agency on an activity. */
export default function PricesScreen() {
  const router = useRouter();
  const { me } = useSession();
  const canEdit = !!me?.permissions.includes('pricing:manage');
  const prices = useRead<{ data: AgencyPrice[] }>('/agency-prices');
  const agencies = useRead<{ data: AgencySummary[] }>('/agencies');
  const activities = useRead<{ data: ActivityView[] }>('/activities');
  const [agencyId, setAgencyId] = useState('');
  const [activityId, setActivityId] = useState('');
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const list = prices.data?.data ?? [];
  const existing = list.find((p) => p.agencyId === agencyId && p.activityId === activityId);
  const sellable = (activities.data?.data ?? []).filter((a) => a.status !== 'ARCHIVED');

  // Choosing a pair that already has a price shows it, ready to change. Only a new choice fills the field: a refresh
  // (focus, foreground, pull) must not overwrite a price being typed.
  const [filledFor, setFilledFor] = useState('');
  const choice = `${agencyId}:${activityId}`;
  useEffect(() => {
    if (existing && filledFor !== choice) {
      setPrice(minorInput(existing.unitPriceMinor));
      setFilledFor(choice);
    }
  }, [existing, filledFor, choice]);

  const write = async (request: () => ReturnType<typeof api>, done: string) => {
    setBusy(true);
    setMessage(null);
    const result = await request();
    setBusy(false);
    if (!result.ok) return setMessage({ text: problemMessage(result.problem), ok: false });
    setMessage({ text: done, ok: true });
    void prices.pull();
  };

  const save = () => {
    if (!agencyId || !activityId) return setMessage({ text: t.pick, ok: false });
    const unitPriceMinor = priceMinor(price);
    if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor > 1_000_000_000) {
      return setMessage({ text: t.priceError, ok: false });
    }
    void write(
      () => api('/agency-prices', { method: 'PUT', body: { agencyId, activityId, unitPriceMinor } }),
      messages.manage.saved,
    );
  };

  const remove = (p: AgencyPrice) =>
    void write(() => api('/agency-prices/' + encodeURIComponent(p.id), { method: 'DELETE' }), t.removed);

  const error = prices.error ?? agencies.error ?? activities.error;
  const loading = !prices.data || !agencies.data || !activities.data;
  return (
    <Screen>
      <SubHeader title={t.title} subtitle={t.subtitle} testID="prices-title" onBack={() => router.back()} />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-5 pb-16">
          {error && <Text className="text-danger">{error}</Text>}
          {loading ? (
            !error && <Spinner />
          ) : (
            <>
              <Text className="text-sm text-muted">{t.hint}</Text>
              {canEdit &&
                (agencies.data!.data.length === 0 || sellable.length === 0 ? (
                  <Text className="text-sm text-muted">
                    {agencies.data!.data.length === 0 ? t.noAgencies : t.noActivities}
                  </Text>
                ) : (
                  <Section>
                    <View className="gap-2">
                      <Text className="text-sm font-medium text-foreground">{t.agency}</Text>
                      <ChipRow
                        testID="prices-agency"
                        options={agencies.data!.data.map((a) => ({ value: a.id, label: a.name }))}
                        value={agencyId}
                        onChange={setAgencyId}
                      />
                    </View>
                    <View className="gap-2">
                      <Text className="text-sm font-medium text-foreground">{t.activity}</Text>
                      <ChipRow
                        testID="prices-activity"
                        options={sellable.map((a) => ({ value: a.id, label: a.name }))}
                        value={activityId}
                        onChange={setActivityId}
                      />
                    </View>
                    <FormField
                      label={t.price}
                      value={price}
                      onChange={setPrice}
                      keyboardType="decimal-pad"
                      maxLength={18}
                      disabled={busy}
                      testID="prices-price"
                    />
                    <View className="flex-row gap-2">
                      <Button className="flex-1" isDisabled={busy} onPress={save} testID="prices-save">
                        {t.add}
                      </Button>
                      {existing && (
                        <Button variant="danger" isDisabled={busy} onPress={() => remove(existing)}>
                          {t.remove}
                        </Button>
                      )}
                    </View>
                  </Section>
                ))}
              {!canEdit && <Text className="text-sm text-muted">{t.readOnly}</Text>}
              {message && <Text className={message.ok ? 'text-success' : 'text-danger'}>{message.text}</Text>}
              {list.length === 0 ? (
                <EmptyState icon="money" title={t.empty} />
              ) : (
                <Section title={t.defined} flush>
                  {list.map((p, i) => (
                    <ListRow
                      key={p.id}
                      title={p.agencyName}
                      subtitle={`${p.activityName} · ${messages.detail.price(p.unitPriceMinor, p.currency)}`}
                      onPress={
                        canEdit
                          ? () => {
                              setAgencyId(p.agencyId);
                              setActivityId(p.activityId);
                              setMessage(null);
                            }
                          : undefined
                      }
                      last={i === list.length - 1}
                    />
                  ))}
                </Section>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
