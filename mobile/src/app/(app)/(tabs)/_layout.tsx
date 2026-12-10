import { Redirect, Tabs } from 'expo-router';
import { useThemeColor } from 'heroui-native';
import { TabIcon, type TabName } from '@/components/tab-icon';
import type { TabsScreenOptions } from 'expo-router/js-tabs';
import { messages } from '@/i18n';
import { activeMembership, useSession } from '@/lib/session';
import { MessageScreen } from '@/components/message-screen';
import { workspaceTabs } from '@/lib/workspace-tabs';

function options(name: TabName): TabsScreenOptions {
  return {
    title: messages.tabs[name],
    tabBarButtonTestID: 'tab-' + name,
    tabBarIcon: ({ color }) => <TabIcon name={name} color={color ?? undefined} />,
  };
}

export default function WorkspaceTabs() {
  const { me } = useSession();
  const [accent, muted, surface, border] = useThemeColor(['accent', 'muted', 'surface', 'border']);
  const member = me && activeMembership(me);
  if (!member || !me) return <Redirect href="/" />;
  if (member.status !== 'ACTIVE' || !me.permissions.includes('booking:read'))
    return (
      <MessageScreen
        title={messages.appName}
        body={member.status === 'SUSPENDED' ? messages.errors.ORGANIZATION_SUSPENDED! : messages.errors.FORBIDDEN!}
      />
    );
  const tabs = workspaceTabs(member.kind, me.permissions);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: muted,
        tabBarStyle: { backgroundColor: surface, borderTopColor: border },
        tabBarLabelStyle: { fontFamily: 'Inter_500Medium' },
      }}
    >
      <Tabs.Screen name="bookings" options={options('bookings')} />
      <Tabs.Protected guard={tabs.newBooking}>
        <Tabs.Screen name="new-booking" options={options('newBooking')} />
      </Tabs.Protected>
      <Tabs.Protected guard={tabs.approvals}>
        <Tabs.Screen name="approvals" options={options('approvals')} />
      </Tabs.Protected>
      <Tabs.Protected guard={tabs.providers}>
        <Tabs.Screen name="providers" options={options('providers')} />
      </Tabs.Protected>
      <Tabs.Protected guard={tabs.requests}>
        <Tabs.Screen name="requests" options={options('requests')} />
      </Tabs.Protected>
    </Tabs>
  );
}
