import { Text } from 'heroui-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { messages } from '@/i18n';
import { Icon } from './icon';
import { useToneColor } from './ui';

const DAY = 24 * 60 * 60 * 1000;
export const addDaysTo = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

/**
 * A row of days to pick from: `back` days before today and `count` days from there. With `browse`, arrows move the
 * selection a week at a time and the row follows it, so any day can be reached (booking lists).
 */
export function DateStrip({
  today,
  value,
  onChange,
  back = 1,
  count = 14,
  browse = false,
}: {
  today: string;
  value: string;
  onChange: (date: string) => void;
  back?: number;
  count?: number;
  browse?: boolean;
}) {
  const [from, setFrom] = useState(() => addDaysTo(today, -back));
  // Keep the selected day inside the row (arrows, links from other screens).
  useEffect(() => {
    const offset = daysBetween(from, value);
    if (offset < 0 || offset >= count) setFrom(addDaysTo(value, -Math.min(back, count - 1)));
  }, [value, from, back, count]);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Bring the selected day into view (a day tile is 56 px wide plus an 8 px gap).
  useEffect(() => {
    const offset = daysBetween(from, value);
    if (offset >= 0 && offset < count) scroll.current?.scrollTo({ x: Math.max(0, (offset - 1) * 64), animated: true });
  }, [value, from, count]);
  const foreground = useToneColor('foreground');
  const days = Array.from({ length: count }, (_, i) => addDaysTo(from, i));
  const strip = (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 pr-4"
      testID="date-strip"
      className="flex-1"
    >
      {days.map((day) => {
        const active = day === value;
        const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
        return (
          <Pressable
            key={day}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={messages.dates.long(day)}
            testID={`day-${day}`}
            onPress={() => onChange(day)}
            className={`w-14 items-center gap-0.5 rounded-2xl border py-2 ${active ? 'border-accent bg-accent' : 'border-border bg-surface'}`}
          >
            <Text className={`text-xs ${active ? 'text-accent-foreground' : 'text-muted'}`}>
              {day === today ? messages.dates.today : messages.dates.weekdayShort[weekday]}
            </Text>
            <Text className={`text-lg font-semibold ${active ? 'text-accent-foreground' : 'text-foreground'}`}>
              {Number(day.slice(8, 10))}
            </Text>
            <Text className={`text-[10px] ${active ? 'text-accent-foreground' : 'text-muted'}`}>
              {messages.dates.monthShort[Number(day.slice(5, 7)) - 1]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
  if (!browse) return strip;
  const arrow = (direction: -1 | 1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={direction < 0 ? messages.dates.previousWeek : messages.dates.nextWeek}
      testID={direction < 0 ? 'week-previous' : 'week-next'}
      onPress={() => onChange(addDaysTo(value, 7 * direction))}
      hitSlop={6}
      className="w-8 items-center justify-center rounded-xl border border-border bg-surface active:bg-surface-secondary"
    >
      <Icon name={direction < 0 ? 'chevronLeft' : 'chevronRight'} color={foreground} size={16} />
    </Pressable>
  );
  return (
    <View className="flex-row items-stretch gap-2">
      {arrow(-1)}
      {strip}
      {arrow(1)}
    </View>
  );
}
