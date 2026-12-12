import { Text } from 'heroui-native';
import { Pressable, ScrollView } from 'react-native';
import { messages } from '@/i18n';

const DAY = 24 * 60 * 60 * 1000;
export const addDaysTo = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** A row of days to pick from (today and the next `count - 1` days, plus `back` days before). */
export function DateStrip({
  today,
  value,
  onChange,
  back = 1,
  count = 14,
}: {
  today: string;
  value: string;
  onChange: (date: string) => void;
  back?: number;
  count?: number;
}) {
  const days = Array.from({ length: back + count }, (_, i) => addDaysTo(today, i - back));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 pr-4"
      testID="date-strip"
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
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
