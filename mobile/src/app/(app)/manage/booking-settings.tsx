import { useRouter } from 'expo-router';
import { Button, Spinner, Text } from 'heroui-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { FormField } from '@/components/form-field';
import { Screen } from '@/components/screen';
import { Section, SubHeader } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type BookingSettings } from '@/lib/manage';
import { useSession } from '@/lib/session';

const t = messages.manage.bookingSettings;

/** Booking rules of a provider (SPR-015-T012, web `/settings/booking`): cut-offs and the cancellation policy. */
export default function BookingSettingsScreen() {
  const router = useRouter();
  const { me } = useSession();
  const canEdit = !!me?.permissions.includes('activity:manage');
  const { data, error, acceptWrite } = useRead<BookingSettings>('/booking-settings');
  const [form, setForm] = useState({ booking: '', cancellation: '', policy: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (data)
      setForm({
        booking: String(data.bookingCutoffMinutes),
        cancellation: String(data.cancellationCutoffMinutes),
        policy: data.cancellationPolicy ?? '',
      });
  }, [data]);

  const save = async () => {
    const minutes = (v: string) => (/^\d+$/.test(v) && Number(v) <= 43200 ? Number(v) : null);
    const booking = minutes(form.booking);
    const cancellation = minutes(form.cancellation);
    if (booking === null || cancellation === null) return setMessage({ text: t.minutesError, ok: false });
    setBusy(true);
    setMessage(null);
    const result = await api<BookingSettings>('/booking-settings', {
      method: 'PUT',
      body: {
        bookingCutoffMinutes: booking,
        cancellationCutoffMinutes: cancellation,
        cancellationPolicy: form.policy.trim() || null,
      },
    });
    setBusy(false);
    if (!result.ok) return setMessage({ text: problemMessage(result.problem), ok: false });
    acceptWrite(result.data);
    setMessage({ text: messages.manage.saved, ok: true });
  };

  return (
    <Screen>
      <SubHeader title={t.title} subtitle={t.subtitle} testID="booking-settings-title" onBack={() => router.back()} />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-5 pb-16">
          {error && <Text className="text-danger">{error}</Text>}
          {!data ? (
            !error && <Spinner />
          ) : (
            <>
              <Section>
                <FormField
                  label={t.bookingCutoff}
                  value={form.booking}
                  onChange={(booking) => setForm({ ...form, booking })}
                  keyboardType="number-pad"
                  maxLength={5}
                  disabled={busy || !canEdit}
                />
                <FormField
                  label={t.cancellationCutoff}
                  value={form.cancellation}
                  onChange={(cancellation) => setForm({ ...form, cancellation })}
                  keyboardType="number-pad"
                  maxLength={5}
                  disabled={busy || !canEdit}
                />
                <FormField
                  label={t.policy}
                  value={form.policy}
                  onChange={(policy) => setForm({ ...form, policy })}
                  maxLength={4000}
                  multiline
                  disabled={busy || !canEdit}
                />
              </Section>
              {message && <Text className={message.ok ? 'text-success' : 'text-danger'}>{message.text}</Text>}
              {canEdit ? (
                <Button size="lg" isDisabled={busy} onPress={() => void save()}>
                  {messages.manage.save}
                </Button>
              ) : (
                <Text className="text-sm text-muted">{t.readOnly}</Text>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
