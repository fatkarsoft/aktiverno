import { useRouter } from 'expo-router';
import { Spinner, Text } from 'heroui-native';
import { useCallback } from 'react';
import { FlatList, Linking, Pressable, RefreshControl, View } from 'react-native';
import { Icon } from '@/components/icon';
import { Screen } from '@/components/screen';
import { EmptyState, IconTile, PageHeader, useToneColor } from '@/components/ui';
import { messages } from '@/i18n';
import { readApi } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useBookingRead } from '@/lib/use-booking-read';

const t = messages.providersList;

/** Providers an agency can book from (SPR-015-T009, web `/providers`), each with a shortcut to a new request. */
export default function Providers() {
  const router = useRouter();
  const { me } = useSession();
  const canBook = !!me?.permissions.includes('booking:create');
  const load = useCallback((signal: AbortSignal) => readApi('/providers', undefined, signal), []);
  const { data, error, refreshing, refresh } = useBookingRead(load);
  const [muted, accent] = [useToneColor('muted'), useToneColor('accent')];
  return (
    <Screen>
      <PageHeader title={t.title} subtitle={t.subtitle} testID="providers-title" />
      {data === null && !error ? (
        <View className="flex-1 items-center justify-center">
          <Spinner />
        </View>
      ) : (
        <FlatList
          data={data?.data ?? []}
          keyExtractor={(p) => p.id}
          contentContainerClassName="gap-3 pb-10"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}
          ListHeaderComponent={error ? <Text className="text-danger">{error}</Text> : undefined}
          ListEmptyComponent={error ? undefined : <EmptyState icon="building" title={t.empty} />}
          renderItem={({ item }) => (
            <View className="gap-3 rounded-2xl border border-border bg-surface p-4">
              <View className="flex-row items-center gap-3">
                <IconTile name="building" />
                <View className="flex-1 gap-0.5">
                  <Text className="text-base font-semibold text-foreground">{item.name}</Text>
                  {item.contactEmail ? <Text className="text-sm text-muted">{item.contactEmail}</Text> : null}
                </View>
                {item.contactPhone ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${messages.detail.call} ${item.contactPhone}`}
                    onPress={() => void Linking.openURL('tel:' + item.contactPhone!.replace(/[^\d+]/g, ''))}
                    className="size-10 items-center justify-center rounded-full border border-border"
                  >
                    <Icon name="phone" color={muted} size={18} />
                  </Pressable>
                ) : null}
              </View>
              {canBook && (
                <Pressable
                  accessibilityRole="button"
                  testID={`provider-book-${item.id}`}
                  onPress={() =>
                    router.navigate({
                      pathname: '/new-booking',
                      params: { providerId: item.id, providerName: item.name },
                    })
                  }
                  className="flex-row items-center justify-center gap-2 rounded-xl bg-accent-soft py-2.5 active:opacity-80"
                >
                  <Icon name="plus" color={accent} size={18} />
                  <Text className="text-sm font-semibold text-accent">{t.book}</Text>
                </Pressable>
              )}
            </View>
          )}
        />
      )}
    </Screen>
  );
}
