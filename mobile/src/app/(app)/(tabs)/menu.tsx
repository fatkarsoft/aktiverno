import Constants from 'expo-constants';
import { Button, Text } from 'heroui-native';
import { Linking, ScrollView, View } from 'react-native';
import { Screen } from '@/components/screen';
import { IconTile, ListRow, PageHeader, Section } from '@/components/ui';
import { messages } from '@/i18n';
import { apiBaseUrl } from '@/lib/config';
import { activeMembership, useSession } from '@/lib/session';

const t = messages.menu;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toLocaleUpperCase('tr-TR'))
    .join('');

/** Menu (SPR-015-T009): who is signed in, for which organization, the web panel and sign-out. */
export default function Menu() {
  const { me, signOut } = useSession();
  const member = me ? activeMembership(me) : undefined;
  if (!me || !member) return null;
  const roles = member.roles.map((role) => t.roles[role]).join(', ');
  return (
    <Screen>
      <ScrollView contentContainerClassName="gap-5 pb-10" showsVerticalScrollIndicator={false}>
        <PageHeader title={t.title} testID="menu-title" />
        <View className="flex-row items-center gap-4 rounded-2xl border border-border bg-surface p-4">
          <View className="size-14 items-center justify-center rounded-full bg-accent-soft">
            <Text className="text-lg font-semibold text-accent">{initials(me.user.name)}</Text>
          </View>
          <View className="flex-1 gap-0.5">
            <Text className="text-base font-semibold text-foreground">{me.user.name}</Text>
            <Text className="text-sm text-muted">{me.user.email}</Text>
          </View>
        </View>
        <Section title={member.kind === 'AGENCY' ? t.agency : t.provider} flush>
          <ListRow icon="building" title={member.name} subtitle={roles} last />
        </Section>
        <Section title={t.web}>
          <View className="flex-row items-start gap-3">
            <IconTile name="globe" tone="default" size={36} />
            <Text className="flex-1 text-sm text-muted">{t.webBody}</Text>
          </View>
          <Button variant="outline" onPress={() => void Linking.openURL(apiBaseUrl())}>
            {t.openWeb}
          </Button>
        </Section>
        <Button testID="sign-out" variant="danger-soft" size="lg" onPress={() => void signOut()}>
          {messages.signOut}
        </Button>
        <Text className="text-center text-xs text-muted">{t.version(Constants.expoConfig?.version ?? '')}</Text>
      </ScrollView>
    </Screen>
  );
}
