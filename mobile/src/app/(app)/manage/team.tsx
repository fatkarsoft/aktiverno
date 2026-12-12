import { useRouter } from 'expo-router';
import { Button, Chip, Spinner, Text } from 'heroui-native';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, Share, View } from 'react-native';
import { FormField } from '@/components/form-field';
import { Screen } from '@/components/screen';
import { ChipRow, IconButton, Section, SubHeader } from '@/components/ui';
import { messages, problemMessage } from '@/i18n';
import { api } from '@/lib/api';
import { useRead, type MemberView, type Role } from '@/lib/manage';
import { activeMembership, useSession } from '@/lib/session';

const t = messages.manage.team;
const ROLE_LIST: Role[] = ['owner', 'manager', 'reservationStaff', 'salesStaff', 'operationsStaff'];
type Link = { url: string; expiresAt: string };
const stamp = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Istanbul' }).format(
        d,
      );
};

/**
 * Team (SPR-015-T012, web `/settings/team`): members and roles. Adding a person (`member:invite`) returns a set-password
 * link the owner passes on (shown once, shared through the phone's share sheet, never logged); roles need
 * `member:update`, removal `member:remove`.
 */
export default function Team() {
  const router = useRouter();
  const { me } = useSession();
  const perms = me?.permissions ?? [];
  const canInvite = perms.includes('member:invite');
  const canUpdate = perms.includes('member:update');
  const canRemove = perms.includes('member:remove');
  const { data, error, refresh, pulling, pull } = useRead<{ data: MemberView[] }>('/members');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'salesStaff' as Role });
  const [link, setLink] = useState<(Link & { name: string }) | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  const call = async <T,>(path: string, method: string, body?: object) => {
    setBusy(true);
    setMessage(null);
    const result = await api<T>(path, { method, body });
    setBusy(false);
    if (!result.ok) {
      setMessage({ text: problemMessage(result.problem), ok: false });
      return null;
    }
    void refresh();
    return result.data;
  };
  const add = async () => {
    if (form.name.trim().length < 1 || !/^\S+@\S+\.\S+$/.test(form.email.trim()))
      return setMessage({ text: t.validation, ok: false });
    const result = await call<{ member: MemberView; setPasswordLink: Link }>('/members', 'POST', {
      name: form.name.trim(),
      email: form.email.trim(),
      role: form.role,
    });
    if (!result) return;
    setLink({ ...result.setPasswordLink, name: result.member.name });
    setMessage({ text: t.added(result.member.name), ok: true });
    setAdding(false);
    setForm({ name: '', email: '', role: 'salesStaff' });
  };
  const newLink = async (m: MemberView) => {
    const result = await call<Link>(`/members/${encodeURIComponent(m.memberId)}/set-password-link`, 'POST');
    if (result) setLink({ ...result, name: m.name });
  };
  const remove = (m: MemberView) =>
    Alert.alert(t.removeConfirm(m.name), undefined, [
      { text: messages.manage.cancel, style: 'cancel' },
      {
        text: t.remove,
        style: 'destructive',
        onPress: () => void call(`/members/${encodeURIComponent(m.memberId)}`, 'DELETE'),
      },
    ]);
  const roleOptions = ROLE_LIST.filter(
    (r) => r !== 'owner' || !!(me && activeMembership(me)?.roles.includes('owner')),
  ).map((r) => ({ value: r, label: messages.menu.roles[r] }));

  return (
    <Screen>
      <SubHeader
        title={t.title}
        subtitle={t.subtitle[(me && activeMembership(me)?.kind) ?? 'PROVIDER']}
        testID="team-title"
        onBack={() => router.back()}
        action={canInvite ? <IconButton icon="plus" label={t.add} onPress={() => setAdding((a) => !a)} /> : undefined}
      />
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerClassName="gap-4 pb-16"
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
        >
          {error && <Text className="text-danger">{error}</Text>}
          {message && <Text className={message.ok ? 'text-success' : 'text-danger'}>{message.text}</Text>}
          {link && (
            <View className="gap-2 rounded-2xl border border-accent bg-accent-soft p-4">
              <Text className="text-sm font-semibold text-foreground">
                {t.link} · {link.name}
              </Text>
              <Text className="text-xs text-muted">{t.linkHint(stamp(link.expiresAt))}</Text>
              <Text selectable className="text-xs text-foreground" numberOfLines={3}>
                {link.url}
              </Text>
              <Button size="sm" onPress={() => void Share.share({ message: link.url })}>
                {t.share}
              </Button>
            </View>
          )}
          {adding && (
            <Section title={t.add}>
              <Text className="text-xs text-muted">{t.addHint}</Text>
              <FormField
                label={t.name}
                value={form.name}
                onChange={(name) => setForm({ ...form, name })}
                maxLength={120}
                disabled={busy}
              />
              <FormField
                label={t.email}
                value={form.email}
                onChange={(email) => setForm({ ...form, email })}
                maxLength={254}
                keyboardType="email-address"
                disabled={busy}
              />
              <Text className="text-sm font-medium text-foreground">{t.role}</Text>
              <ChipRow options={roleOptions} value={form.role} onChange={(role) => setForm({ ...form, role })} />
              <Button isDisabled={busy} onPress={() => void add()}>
                {messages.manage.add}
              </Button>
            </Section>
          )}
          {!data ? (
            !error && <Spinner />
          ) : (
            <Section flush>
              {data.data.map((m, i) => (
                <View
                  key={m.memberId}
                  className={`gap-2 px-4 py-3 ${i < data.data.length - 1 ? 'border-b border-border' : ''}`}
                >
                  <View className="flex-row items-center gap-3">
                    <View className="size-10 items-center justify-center rounded-full bg-accent-soft">
                      <Text className="text-sm font-semibold text-accent">
                        {m.name.slice(0, 1).toLocaleUpperCase('tr-TR')}
                      </Text>
                    </View>
                    <View className="flex-1 gap-0.5">
                      <Text className="text-base font-medium text-foreground">
                        {m.name}
                        {m.isYou ? ` (${t.you})` : ''}
                      </Text>
                      <Text className="text-xs text-muted">{m.email}</Text>
                    </View>
                    {m.role && (
                      <Chip size="sm" variant="soft" color="accent">
                        {messages.menu.roles[m.role]}
                      </Chip>
                    )}
                  </View>
                  {!m.passwordSet && <Text className="text-xs text-warning">{t.passwordPending}</Text>}
                  {editing === m.memberId && canUpdate && (
                    <ChipRow
                      options={roleOptions}
                      value={m.role ?? 'salesStaff'}
                      onChange={(role) => {
                        setEditing(null);
                        void call(`/members/${encodeURIComponent(m.memberId)}`, 'PATCH', { role });
                      }}
                    />
                  )}
                  {!m.isYou && (canUpdate || canRemove || (canInvite && !m.passwordSet)) && (
                    <View className="flex-row flex-wrap gap-2">
                      {canUpdate && (
                        <Button
                          size="sm"
                          variant="outline"
                          isDisabled={busy}
                          onPress={() => setEditing(editing === m.memberId ? null : m.memberId)}
                        >
                          {t.role}
                        </Button>
                      )}
                      {canInvite && !m.passwordSet && (
                        <Button size="sm" variant="outline" isDisabled={busy} onPress={() => void newLink(m)}>
                          {t.newLink}
                        </Button>
                      )}
                      {canRemove && (
                        <Button size="sm" variant="danger-soft" isDisabled={busy} onPress={() => remove(m)}>
                          {t.remove}
                        </Button>
                      )}
                    </View>
                  )}
                </View>
              ))}
            </Section>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
