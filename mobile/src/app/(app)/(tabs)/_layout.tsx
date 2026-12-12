import { Redirect, Tabs } from 'expo-router';
import type { TabsScreenOptions } from 'expo-router/js-tabs';
import { Text, useThemeColor } from 'heroui-native';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/icon';
import { MessageScreen } from '@/components/message-screen';
import { messages } from '@/i18n';
import { activeMembership, useSession } from '@/lib/session';
import { workspaceTabs } from '@/lib/workspace-tabs';

type TabName = 'home' | 'bookings' | 'approvals' | 'providers' | 'menu';
const ICON: Record<TabName, IconName> = {
  home: 'home',
  bookings: 'calendar',
  approvals: 'checkCircle',
  providers: 'building',
  menu: 'menu',
};

function options(name: TabName): TabsScreenOptions {
  return {
    title: messages.tabs[name],
    tabBarButtonTestID: 'tab-' + name,
    tabBarIcon: ({ color }) => <Icon name={ICON[name]} color={color ?? undefined} size={26} />,
    // Long names ("Organizasyonlar") shrink to fit their tab instead of being cut off.
    tabBarLabel: ({ color }) => (
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={{ color, fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 }}
      >
        {messages.tabs[name]}
      </Text>
    ),
  };
}

/**
 * Bottom tabs (SPR-015-T009). New bookings sit in the middle as a raised "+" so they are one tap away from every
 * screen (owner request 2026-12-13); the menu holds the account, organization and sign-out.
 */
export default function WorkspaceTabs() {
  const { me } = useSession();
  const insets = useSafeAreaInsets();
  const [accent, accentForeground, muted, surface, border] = useThemeColor([
    'accent',
    'accent-foreground',
    'muted',
    'surface',
    'border',
  ]);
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
  const newLabel = member.kind === 'AGENCY' ? messages.tabs.newRequest : messages.tabs.newBooking;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: muted,
        // Room for the icon and its label above the home indicator: 64 pt plus the bottom safe area.
        tabBarStyle: {
          backgroundColor: surface,
          borderTopColor: border,
          height: 64 + insets.bottom,
          paddingTop: 8,
          paddingBottom: Math.max(insets.bottom, 8),
        },
        tabBarItemStyle: { paddingVertical: 2 },
        tabBarLabelStyle: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 },
      }}
    >
      <Tabs.Screen name="home" options={options('home')} />
      <Tabs.Screen name="bookings" options={options('bookings')} />
      <Tabs.Protected guard={tabs.newBooking}>
        <Tabs.Screen
          name="new-booking"
          options={{
            title: newLabel,
            tabBarButtonTestID: 'tab-newBooking',
            tabBarAccessibilityLabel: newLabel,
            tabBarLabel: () => null,
            // The round button needs less room than a labelled tab, so the side tabs get a little more.
            tabBarItemStyle: { flex: 0.8 },
            tabBarButton: ({ onPress, testID, accessibilityLabel, accessibilityState, style }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={accessibilityLabel}
                accessibilityState={accessibilityState}
                testID={testID}
                onPress={onPress}
                style={style}
                className="items-center justify-center"
              >
                <View
                  className="size-16 items-center justify-center rounded-full border-4 border-surface bg-accent"
                  style={{ marginTop: -30, boxShadow: '0px 6px 16px rgba(127, 86, 217, 0.35)' }}
                >
                  <Icon name="plus" color={accentForeground} size={30} strokeWidth={2.25} />
                </View>
              </Pressable>
            ),
          }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={tabs.approvals}>
        <Tabs.Screen name="approvals" options={options('approvals')} />
      </Tabs.Protected>
      <Tabs.Protected guard={tabs.providers}>
        <Tabs.Screen name="providers" options={options('providers')} />
      </Tabs.Protected>
      <Tabs.Screen name="menu" options={options('menu')} />
    </Tabs>
  );
}
