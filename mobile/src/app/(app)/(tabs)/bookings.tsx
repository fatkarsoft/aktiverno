import { useLocalSearchParams, useRouter } from 'expo-router';
import { Spinner, Text } from 'heroui-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, RefreshControl, TextInput, View } from 'react-native';
import { BookingCard } from '@/components/booking-card';
import { DateStrip } from '@/components/date-strip';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { ChipRow, EmptyState, IconButton, PageHeader, useToneColor } from '@/components/ui';
import { messages } from '@/i18n';
import { api, readApi, type ApiResult } from '@/lib/api';
import { todayInIstanbul } from '@/lib/config';
import { activeMembership, useSession } from '@/lib/session';
import type { Booking } from '@/lib/types';
import { useBookingRead } from '@/lib/use-booking-read';

const t = messages.list;
type Filter = 'all' | 'decision' | 'PENDING' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'all', label: t.all },
  { value: 'decision', label: t.needsDecision },
  { value: 'PENDING', label: messages.bookings.status.PENDING },
  { value: 'CONFIRMED', label: messages.bookings.status.CONFIRMED },
  { value: 'COMPLETED', label: messages.bookings.status.COMPLETED },
  { value: 'CANCELLED', label: messages.bookings.status.CANCELLED },
];

/** Reads every page of one day's bookings (`GET /api/v1/bookings`), filtered on the server. */
async function dayBookings(day: string, filter: Filter, signal: AbortSignal): Promise<ApiResult<Booking[]>> {
  const query = new URLSearchParams({ from: day, to: day, limit: '100' });
  if (filter === 'decision') query.set('needsDecision', 'true');
  else if (filter !== 'all') query.set('status', filter);
  const rows: Booking[] = [];
  while (true) {
    const result = await readApi('/bookings', query, signal);
    if (!result.ok) return result;
    rows.push(...result.data.data);
    if (!result.data.nextCursor) return { ok: true, data: rows };
    if (signal.aborted) return { ok: false, problem: { status: 0 } };
    query.set('cursor', result.data.nextCursor);
  }
}

/**
 * Bookings (SPR-015-T009, web `/bookings`): a day at a time with a day strip and status filters, or a search across
 * all days by guest name or booking number (`GET /api/v1/bookings/search`). Providers see their bookings, agencies their
 * own requests and bookings.
 */
export default function Bookings() {
  const { me } = useSession();
  const membership = me ? activeMembership(me) : undefined;
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string; at?: string }>();
  const today = todayInIstanbul();
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<Filter>('all');
  const [searching, setSearching] = useState(false);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const muted = useToneColor('muted');
  const isAgency = membership?.kind === 'AGENCY';

  // The start page links here with a day (`at` makes each tap a new link): show that day, not an earlier search.
  useEffect(() => {
    if (!params.date || !/^\d{4}-\d{2}-\d{2}$/.test(params.date)) return;
    setDay(params.date);
    setSearching(false);
    setText('');
    setQuery('');
  }, [params.date, params.at]);
  // Search after a short pause in typing.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [text]);

  const validQuery = query.length >= 2 || /^#?\d+$/.test(query);
  const load = useCallback(
    async (signal: AbortSignal): Promise<ApiResult<Booking[]>> => {
      if (!searching) return dayBookings(day, filter, signal);
      if (!validQuery) return { ok: true, data: [] };
      const result = await api<{ data: Booking[] }>(`/bookings/search?q=${encodeURIComponent(query)}`, { signal });
      return result.ok ? { ok: true, data: result.data.data } : result;
    },
    [day, filter, searching, query, validQuery],
  );
  // A new day, filter or search changes `load`, and the hook reads again.
  const { data, error, refreshing, refresh } = useBookingRead(load);

  const subtitle = useMemo(
    () => (searching ? t.searchResults : `${messages.dates.long(day)}${data ? ' · ' + t.count(data.length) : ''}`),
    [searching, day, data],
  );

  return (
    <Screen>
      <PageHeader
        testID="bookings-title"
        title={isAgency ? messages.bookings.agencyTitle : t.title}
        subtitle={subtitle}
        action={
          <IconButton
            icon={searching ? 'x' : 'search'}
            label={searching ? messages.detail.cancel : t.search}
            testID="bookings-search-toggle"
            onPress={() => {
              setSearching((s) => !s);
              setText('');
              setQuery('');
            }}
          />
        }
      />
      {searching ? (
        <View className="mb-3 flex-row items-center gap-2 rounded-xl border border-border bg-surface px-3">
          <Icon name="search" color={muted} size={18} />
          <TextInput
            autoFocus
            testID="bookings-search"
            value={text}
            onChangeText={setText}
            placeholder={t.search}
            placeholderTextColor={muted}
            returnKeyType="search"
            maxLength={60}
            className="flex-1 py-3 text-base text-foreground"
            style={{ fontFamily: 'Inter_400Regular' }}
          />
        </View>
      ) : (
        <View className="mb-3 gap-3">
          <DateStrip today={today} value={day} onChange={setDay} back={3} count={21} browse />
          <ChipRow options={FILTERS} value={filter} onChange={setFilter} testID="filter" />
        </View>
      )}
      {data === null && !error ? (
        <View className="flex-1 items-center justify-center">
          <Spinner />
        </View>
      ) : (
        <FlatList
          data={data ?? []}
          keyExtractor={(b) => b.id}
          contentContainerClassName="gap-3 pb-10"
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
          ListHeaderComponent={error ? <Text className="text-danger">{error}</Text> : undefined}
          ListEmptyComponent={
            error ? undefined : searching ? (
              <EmptyState icon="search" title={validQuery ? t.emptyFiltered : t.searchHint} />
            ) : (
              <EmptyState
                icon="calendar"
                title={filter === 'all' ? (day === today ? messages.bookings.empty : t.empty) : t.emptyFiltered}
              />
            )
          }
          renderItem={({ item }) => (
            <BookingCard
              booking={item}
              showDate={searching}
              party={isAgency ? item.providerName : (item.agencyName ?? messages.detail.direct)}
              onPress={() => router.push({ pathname: '/booking/[id]', params: { id: item.id } })}
            />
          )}
        />
      )}
    </Screen>
  );
}
