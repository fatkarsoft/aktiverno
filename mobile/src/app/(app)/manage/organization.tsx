import { useRouter } from 'expo-router';
import { Button, Spinner, Text } from 'heroui-native';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { FormField } from '@/components/form-field';
import { Screen } from '@/components/screen';
import { InfoRow, Section, SubHeader } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type OrganizationView } from '@/lib/manage';
import { activeMembership, useSession } from '@/lib/session';

const t = messages.manage.organization;
const empty = { name: '', legalName: '', taxNumber: '', contactEmail: '', contactPhone: '' };

/** Organization settings (SPR-015-T012, web `/settings/organization`); changes need `organization:update`. */
export default function OrganizationSettings() {
  const router = useRouter();
  const { me, reload } = useSession();
  const canEdit = !!me?.permissions.includes('organization:update');
  const kind = (me && activeMembership(me)?.kind) ?? 'PROVIDER';
  // `GET /organization` answers `{ organization, membership }`.
  const { data: read, error, acceptWrite } = useRead<{ organization: OrganizationView }>('/organization');
  const data = read?.organization ?? null;
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (data)
      setForm({
        name: data.name,
        legalName: data.legalName,
        taxNumber: data.taxNumber ?? '',
        contactEmail: data.contactEmail ?? '',
        contactPhone: data.contactPhone ?? '',
      });
  }, [data]);

  const save = async () => {
    if (!form.name.trim() || !form.legalName.trim())
      return setMessage({ text: messages.errors.VALIDATION_FAILED!, ok: false });
    setBusy(true);
    setMessage(null);
    const result = await api<{ organization: OrganizationView }>('/organization', {
      method: 'PATCH',
      body: {
        name: form.name.trim(),
        legalName: form.legalName.trim(),
        taxNumber: form.taxNumber.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
      },
    });
    setBusy(false);
    if (!result.ok) return setMessage({ text: problemMessage(result.problem), ok: false });
    acceptWrite({ organization: result.data.organization });
    setMessage({ text: messages.manage.saved, ok: true });
    // The name shows in the app's header and menu.
    void reload();
  };
  const field = (key: keyof typeof empty, label: string, max: number, keyboardType?: 'email-address' | 'phone-pad') => (
    <FormField
      label={label}
      value={form[key]}
      onChange={(value) => setForm({ ...form, [key]: value })}
      maxLength={max}
      keyboardType={keyboardType}
      disabled={busy || !canEdit}
    />
  );

  return (
    <Screen>
      <SubHeader title={t.title[kind]} subtitle={t.subtitle} testID="organization-title" onBack={() => router.back()} />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName="gap-5 pb-16">
          {error && <Text className="text-danger">{error}</Text>}
          {!data ? (
            !error && <Spinner />
          ) : (
            <>
              <Section>
                <InfoRow icon="building" label={t.kind} value={t.kinds[data.kind]} />
              </Section>
              <Section>
                {field('name', t.name[kind], 120)}
                {field('legalName', t.legalName, 200)}
                {field('taxNumber', t.taxNumber, 40)}
                {field('contactEmail', t.contactEmail, 254, 'email-address')}
                {field('contactPhone', t.contactPhone, 40, 'phone-pad')}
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
