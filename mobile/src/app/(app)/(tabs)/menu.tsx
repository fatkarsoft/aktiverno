import Constants from 'expo-constants';
import { Button, Text } from 'heroui-native';
import { useRouter, type Href } from 'expo-router';
import { Linking, ScrollView, View } from 'react-native';
import type { IconName } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ListRow, PageHeader, Section, type Tone } from '@/components/ui';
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
  const router = useRouter();
  const member = me ? activeMembership(me) : undefined;
  if (!me || !member) return null;
  const roles = member.roles.map((role) => t.roles[role]).join(', ');
  const can = (permission: string) => me.permissions.includes(permission);
  const provider = member.kind === 'PROVIDER';
  type Row = { href: Href; icon: IconName; tone?: Tone; title: string; subtitle?: string; testID: string };
  const manage: Row[] = [
    ...(provider && can('activity:read')
      ? [
          {
            href: '/manage/activities' as Href,
            icon: 'ticket' as const,
            title: messages.manage.activities.title,
            subtitle: messages.manage.activities.subtitle,
            testID: 'menu-activities',
          },
        ]
      : []),
    ...(provider
      ? [
          {
            href: '/manage/resources' as Href,
            icon: 'cube' as const,
            tone: 'success' as const,
            title: messages.manage.resources.title,
            subtitle: messages.manage.resources.subtitle,
            testID: 'menu-resources',
          },
        ]
      : []),
    ...(can('report:read') || can('report:read-own')
      ? [
          {
            href: '/manage/reports' as Href,
            icon: 'chart' as const,
            tone: 'warning' as const,
            title: messages.manage.reports.title,
            subtitle: messages.manage.reports.subtitle,
            testID: 'menu-reports',
          },
        ]
      : []),
  ];
  const settings: Row[] = [
    {
      href: '/manage/organization',
      icon: 'building',
      title: messages.manage.organization.title[member.kind],
      subtitle: messages.manage.organization.subtitle,
      testID: 'menu-organization',
    },
    {
      href: '/manage/team',
      icon: 'users',
      title: messages.manage.team.title,
      subtitle: messages.manage.team.subtitle[member.kind],
      testID: 'menu-team',
    },
    ...(provider
      ? [
          {
            href: '/manage/booking-settings' as Href,
            icon: 'settings' as const,
            title: messages.manage.bookingSettings.title,
            subtitle: messages.manage.bookingSettings.subtitle,
            testID: 'menu-booking-settings',
          },
          {
            href: '/manage/prices' as Href,
            icon: 'money' as const,
            title: messages.manage.prices.title,
            subtitle: messages.manage.prices.subtitle,
            testID: 'menu-prices',
          },
        ]
      : []),
  ];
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
        {manage.length > 0 && (
          <Section title={messages.manage.section} flush>
            {manage.map((row, i) => (
              <ListRow key={row.testID} {...row} onPress={() => router.push(row.href)} last={i === manage.length - 1} />
            ))}
          </Section>
        )}
        <Section title={messages.manage.settingsSection} flush>
          {settings.map((row) => (
            <ListRow key={row.testID} {...row} onPress={() => router.push(row.href)} />
          ))}
          <ListRow
            icon="globe"
            tone="default"
            title={t.openWeb}
            onPress={() => void Linking.openURL(apiBaseUrl())}
            last
          />
        </Section>
        <Button testID="sign-out" variant="danger-soft" size="lg" onPress={() => void signOut()}>
          {messages.signOut}
        </Button>
        <Text className="text-center text-xs text-muted">{t.version(Constants.expoConfig?.version ?? '')}</Text>
      </ScrollView>
    </Screen>
  );
}
