import { useRouter } from 'expo-router';
import { Spinner, Text } from 'heroui-native';
import { useCallback } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { BookingCard } from '@/components/booking-card';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { EmptyState, PageHeader, Section, StatTile, useToneColor } from '@/components/ui';
import { messages } from '@/i18n';
import { readApi } from '@/lib/api';
import { activeMembership, useSession } from '@/lib/session';
import type { Booking, Dashboard } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';
import { workspaceTabs } from '@/lib/workspace-tabs';

const t = messages.home;

/** Seven days as bars: how full the coming week is (the web's start page shows the same counts). */
function Week({ week, onPick }: { week: Dashboard['week']; onPick: (date: string) => void }) {
  const max = Math.max(1, ...week.map((d) => d.bookings));
  return (
    <View className="flex-row items-end justify-between gap-2" accessibilityRole="summary">
      {week.map((day, i) => {
        const weekday = new Date(`${day.date}T12:00:00Z`).getUTCDay();
        return (
          <Pressable
            key={day.date}
            accessibilityRole="button"
            accessibilityLabel={`${messages.dates.long(day.date)}: ${t.weekDay(day.bookings, day.people)}`}
            onPress={() => onPick(day.date)}
            className="flex-1 items-center gap-1.5"
          >
            <Text className="text-xs font-semibold text-foreground">{day.bookings}</Text>
            <View className="h-20 w-full justify-end overflow-hidden rounded-lg bg-background-secondary">
              <View
                className={i === 0 ? 'rounded-lg bg-accent' : 'rounded-lg bg-accent-soft'}
                style={{ height: `${Math.max(6, Math.round((day.bookings / max) * 100))}%` }}
              />
            </View>
            <Text className={`text-xs ${i === 0 ? 'font-semibold text-accent' : 'text-muted'}`}>
              {i === 0 ? messages.dates.today : messages.dates.weekdayShort[weekday]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Start page (SPR-015-T009, web `/`): today at a glance from `GET /api/v1/dashboard`, the next bookings, the coming
 * week, and a shortcut to a new booking. Refreshes on focus, foreground and pull like every booking screen.
 */
export default function Home() {
  const { me } = useSession();
  const member = me ? activeMembership(me) : undefined;
  const router = useRouter();
  const load = useCallback((signal: AbortSignal) => readApi('/dashboard', undefined, signal), []);
  const { data, error, refreshing, refresh } = useBookingRead(load);
  const warning = useToneColor('warning');
  const tabs = member && me ? workspaceTabs(member.kind, me.permissions) : null;
  const agency = member?.kind === 'AGENCY';
  const open = (b: Booking) => router.push({ pathname: '/booking/[id]', params: { id: b.id } });
  const showDay = (date: string) =>
    router.navigate({ pathname: '/bookings', params: { date, at: String(Date.now()) } });

  return (
    <Screen>
      <ScrollView
        contentContainerClassName="gap-5 pb-10"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
      >
        <PageHeader
          testID="home-title"
          subtitle={member?.name}
          title={me ? t.greeting(me.user.name) : messages.appName}
        />
        {error && <Text className="text-danger">{error}</Text>}
        {!data ? (
          !error && (
            <View className="items-center py-16">
              <Spinner />
            </View>
          )
        ) : (
          <>
            {data.kind === 'PROVIDER' && data.pendingDecisions > 0 && tabs?.approvals && (
              <Pressable
                accessibilityRole="button"
                testID="home-pending"
                onPress={() => router.navigate('/approvals')}
                className="flex-row items-center gap-3 rounded-2xl border border-warning bg-warning-soft px-4 py-3"
              >
                <Icon name="bell" color={warning} size={22} />
                <Text className="flex-1 text-sm font-semibold text-foreground">
                  {t.pendingBanner(data.pendingDecisions)}
                </Text>
                <Icon name="chevronRight" color={warning} size={18} />
              </Pressable>
            )}
            <View className="flex-row flex-wrap gap-3">
              {data.kind === 'PROVIDER' ? (
                <>
                  <StatTile
                    icon="calendar"
                    label={t.todayBookings}
                    value={String(data.todayBookings)}
                    onPress={() => showDay(data.today)}
                  />
                  <StatTile icon="people" tone="success" label={t.todayPeople} value={String(data.todayPeople)} />
                  <StatTile icon="vehicle" tone="warning" label={t.todayUnits} value={String(data.todayUnits)} />
                  <StatTile
                    icon="money"
                    tone="default"
                    label={t.todayRevenue}
                    value={messages.detail.price(data.todayRevenueMinor, 'TRY')}
                  />
                </>
              ) : (
                <>
                  <StatTile
                    icon="calendar"
                    label={t.upcoming}
                    value={String(data.upcomingBookings)}
                    onPress={() => router.navigate('/bookings')}
                  />
                  <StatTile icon="clock" tone="warning" label={t.waiting} value={String(data.waiting)} />
                </>
              )}
            </View>
            {tabs?.newBooking && (
              <Pressable
                accessibilityRole="button"
                testID="home-new-booking"
                onPress={() => router.navigate('/new-booking')}
                className="flex-row items-center gap-3 rounded-2xl bg-accent px-4 py-4 active:opacity-90"
              >
                <View className="size-10 items-center justify-center rounded-xl bg-white/20">
                  <Icon name="plus" color="#fff" size={22} strokeWidth={2} />
                </View>
                <Text className="flex-1 text-base font-semibold text-accent-foreground">
                  {agency ? t.newRequest : t.newBooking}
                </Text>
                <Icon name="chevronRight" color="#fff" size={18} />
              </Pressable>
            )}
            <Section title={t.week}>
              <Week week={data.week} onPick={showDay} />
            </Section>
            <View className="gap-2">
              <View className="flex-row items-center justify-between px-1">
                <Text className="text-sm font-semibold text-muted uppercase">{agency ? t.nextAgency : t.next}</Text>
                <Pressable accessibilityRole="button" onPress={() => router.navigate('/bookings')} hitSlop={8}>
                  <Text className="text-sm font-semibold text-accent">{t.seeAll}</Text>
                </Pressable>
              </View>
              {data.next.length === 0 ? (
                <View className="rounded-2xl border border-border bg-surface">
                  <EmptyState icon="calendar" title={t.noNext} />
                </View>
              ) : (
                <View className="gap-3">
                  {data.next.map((b) => (
                    <BookingCard
                      key={b.id}
                      booking={b}
                      showDate={agency}
                      party={agency ? b.providerName : (b.agencyName ?? messages.detail.direct)}
                      onPress={() => open(b)}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
