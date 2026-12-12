import { useRouter } from 'expo-router';
import { Spinner, Text } from 'heroui-native';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Screen } from '@/components/screen';
import { ChipRow, EmptyState, Section, StatTile, SubHeader } from '@/components/ui';
import { messages } from '@/i18n';
import { todayInIstanbul } from '@/lib/config';
import { useRead, type BookingReport, type OccupancyReport, type ReportGroup } from '@/lib/manage';
import { formatTry, presetRange } from '@/lib/manage-format';
import { activeMembership, useSession } from '@/lib/session';

const t = messages.manage.reports;
type Preset = keyof typeof t.presets;
type Tab = 'sales' | 'occupancy';

const short = (day: string) => `${day.slice(8, 10)}.${day.slice(5, 7)}.${day.slice(0, 4)}`;

/** Reports (SPR-015-T011, web `/reports`): bookings and revenue by period and breakdown; providers also occupancy. */
export default function Reports() {
  const router = useRouter();
  const { me } = useSession();
  const member = me ? activeMembership(me) : undefined;
  const provider = member?.kind === 'PROVIDER';
  const canOccupancy = provider && !!me?.permissions.includes('report:read');
  const [tab, setTab] = useState<Tab>('sales');
  const [preset, setPreset] = useState<Preset>('thisMonth');
  const [group, setGroup] = useState<ReportGroup>('day');
  const { from, to } = presetRange(preset, todayInIstanbul());
  const sales = useRead<BookingReport>(
    tab === 'sales' ? `/reports/bookings?from=${from}&to=${to}&groupBy=${group}` : null,
  );
  const occupancy = useRead<OccupancyReport>(tab === 'occupancy' ? `/reports/occupancy?from=${from}&to=${to}` : null);
  const active = tab === 'sales' ? sales : occupancy;
  const groups: { value: ReportGroup; label: string }[] = [
    { value: 'day', label: t.groups.day },
    { value: 'month', label: t.groups.month },
    { value: 'activity', label: t.groups.activity },
    { value: 'party', label: provider ? t.groups.partyProvider : t.groups.partyAgency },
    { value: 'staff', label: t.groups.staff },
  ];

  return (
    <Screen>
      <SubHeader
        title={t.title}
        subtitle={t.period(short(from), short(to))}
        testID="reports-title"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerClassName="gap-4 pb-12"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={active.refreshing} onRefresh={() => void active.refresh()} />}
      >
        {canOccupancy && (
          <ChipRow
            options={[
              { value: 'sales', label: t.sales },
              { value: 'occupancy', label: t.occupancy },
            ]}
            value={tab}
            onChange={setTab}
          />
        )}
        <ChipRow
          options={(Object.keys(t.presets) as Preset[]).map((p) => ({ value: p, label: t.presets[p] }))}
          value={preset}
          onChange={setPreset}
        />
        {active.error && <Text className="text-danger">{active.error}</Text>}
        {tab === 'sales' ? (
          !sales.data ? (
            !sales.error && <Spinner />
          ) : (
            <>
              {sales.data.ownOnly && <Text className="text-xs text-muted">{t.ownOnly}</Text>}
              <View className="flex-row flex-wrap gap-3">
                <StatTile icon="money" label={t.expected} value={formatTry(sales.data.totals.confirmedMinor)} />
                <StatTile
                  icon="checkCircle"
                  tone="success"
                  label={t.realized}
                  value={formatTry(sales.data.totals.completedMinor)}
                />
                <StatTile icon="people" tone="warning" label={t.people} value={String(sales.data.totals.people)} />
                <StatTile icon="vehicle" tone="default" label={t.vehicles} value={String(sales.data.totals.units)} />
              </View>
              <Text className="text-xs text-muted">
                {t.other(
                  sales.data.totals.pendingCount,
                  sales.data.totals.cancelledCount,
                  sales.data.totals.noShowCount,
                )}
              </Text>
              <ChipRow options={groups} value={group} onChange={setGroup} />
              {sales.data.rows.length === 0 ? (
                <EmptyState icon="chart" title={t.empty} />
              ) : (
                <Section flush>
                  {sales.data.rows.map((row, i) => (
                    <View
                      key={row.key}
                      className={`gap-1 px-4 py-3 ${i < sales.data!.rows.length - 1 ? 'border-b border-border' : ''}`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 text-sm font-semibold text-foreground" numberOfLines={1}>
                          {row.key === 'direct'
                            ? t.direct
                            : row.key === 'agency'
                              ? t.agencyEntries
                              : group === 'day'
                                ? short(row.key)
                                : row.label}
                        </Text>
                        <Text className="text-sm font-semibold text-foreground">
                          {formatTry(row.confirmedMinor + row.completedMinor)}
                        </Text>
                      </View>
                      <Text className="text-xs text-muted">
                        {t.bookings(row.confirmedCount + row.completedCount)} · {row.people}{' '}
                        {t.people.toLocaleLowerCase('tr-TR')}
                        {row.units > 0 ? ` · ${row.units} ${t.vehicles.toLocaleLowerCase('tr-TR')}` : ''}
                      </Text>
                    </View>
                  ))}
                </Section>
              )}
            </>
          )
        ) : !occupancy.data ? (
          !occupancy.error && <Spinner />
        ) : occupancy.data.pools.length === 0 ? (
          <EmptyState icon="cube" title={t.noPools} />
        ) : (
          occupancy.data.pools.map((p) => (
            <Section key={p.poolId} title={`${p.name} · ${p.quantity}`}>
              <Text className="text-sm text-foreground">{t.usedDays(p.usedDays)}</Text>
              {p.peakDay && (
                <Text className="text-sm text-foreground">{t.peak(p.peak, p.quantity, short(p.peakDay))}</Text>
              )}
              {p.averagePeakRate !== null && (
                <View className="gap-1.5">
                  <Text className="text-sm text-foreground">{t.averagePeak(p.averagePeakRate)}</Text>
                  <View className="h-2 overflow-hidden rounded-full bg-background-secondary">
                    <View
                      className="h-2 rounded-full bg-accent"
                      style={{ width: `${Math.round(p.averagePeakRate * 100)}%` }}
                    />
                  </View>
                </View>
              )}
              <Text className="text-xs text-muted">{t.hours(Math.round(p.resourceHours))}</Text>
            </Section>
          ))
        )}
      </ScrollView>
    </Screen>
  );
}
