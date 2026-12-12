import { Text, useThemeColor } from 'heroui-native';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { messages } from '@/i18n';
import { Icon, type IconName } from './icon';

/**
 * Small building blocks for the app's screens (SPR-015-T009): one look for headers, sections, empty states, stats,
 * key/value rows and filter chips, on the web's Untitled UI tokens (UI_GUIDELINES §5). Light theme only.
 */

export type Tone = 'accent' | 'success' | 'warning' | 'danger' | 'default';

/** Theme colors for icons (SVG needs a color value, not a class). */
export function useToneColor(tone: Tone | 'muted' | 'foreground'): string {
  const [color] = useThemeColor([tone === 'default' ? 'muted' : tone]);
  return color;
}

const SOFT: Record<Tone, string> = {
  accent: 'bg-accent-soft',
  success: 'bg-success-soft',
  warning: 'bg-warning-soft',
  danger: 'bg-danger-soft',
  default: 'bg-default',
};

/** An icon in a soft, rounded tile (list leading, stat and section icons). */
export function IconTile({ name, tone = 'accent', size = 40 }: { name: IconName; tone?: Tone; size?: number }) {
  const color = useToneColor(tone);
  return (
    <View className={`items-center justify-center rounded-xl ${SOFT[tone]}`} style={{ width: size, height: size }}>
      <Icon name={name} color={color} size={Math.round(size * 0.5)} />
    </View>
  );
}

/** Large page title with an optional subtitle and trailing action. */
export function PageHeader({
  title,
  subtitle,
  action,
  testID,
}: {
  title: string;
  subtitle?: string | null;
  action?: ReactNode;
  testID?: string;
}) {
  return (
    <View className="flex-row items-end justify-between gap-3 pt-3 pb-4">
      <View className="flex-1 gap-1">
        {subtitle ? <Text className="text-sm font-medium text-muted">{subtitle}</Text> : null}
        <Text testID={testID} className="text-2xl font-semibold text-foreground">
          {title}
        </Text>
      </View>
      {action}
    </View>
  );
}

/** A titled group of content on a surface card. */
export function Section({
  title,
  action,
  children,
  flush = false,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  return (
    <View className="gap-2">
      {(title || action) && (
        <View className="flex-row items-center justify-between px-1">
          {title ? <Text className="text-sm font-semibold text-muted uppercase">{title}</Text> : <View />}
          {action}
        </View>
      )}
      <View
        className={`overflow-hidden rounded-2xl border border-border bg-surface ${flush ? '' : 'gap-4 p-4'}`}
        style={{ boxShadow: '0px 1px 2px rgba(10, 13, 18, 0.05)' }}
      >
        {children}
      </View>
    </View>
  );
}

/** Label/value row with a leading icon (detail screens). Hidden when there is no value. */
export function InfoRow({
  icon,
  label,
  value,
  onPress,
}: {
  icon: IconName;
  label: string;
  value?: string | null;
  onPress?: () => void;
}) {
  const muted = useToneColor('muted');
  if (!value) return null;
  const body = (
    <View className="flex-row items-start gap-3">
      <View className="pt-0.5">
        <Icon name={icon} color={muted} size={20} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="text-xs text-muted">{label}</Text>
        <Text className="text-base text-foreground">{value}</Text>
      </View>
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress}>
      {body}
    </Pressable>
  ) : (
    body
  );
}

/** A tappable list row inside a flush Section (menus, settings, simple lists). */
export function ListRow({
  icon,
  tone = 'accent',
  title,
  subtitle,
  trailing,
  onPress,
  testID,
  last = false,
}: {
  icon?: IconName;
  tone?: Tone;
  title: string;
  subtitle?: string | null;
  trailing?: ReactNode;
  onPress?: () => void;
  testID?: string;
  last?: boolean;
}) {
  const muted = useToneColor('muted');
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      testID={testID}
      onPress={onPress}
      disabled={!onPress}
      className={`flex-row items-center gap-3 px-4 py-3.5 active:bg-surface-secondary ${last ? '' : 'border-b border-border'}`}
    >
      {icon && <IconTile name={icon} tone={tone} size={36} />}
      <View className="flex-1 gap-0.5">
        <Text className="text-base font-medium text-foreground">{title}</Text>
        {subtitle ? <Text className="text-sm text-muted">{subtitle}</Text> : null}
      </View>
      {trailing}
      {onPress && <Icon name="chevronRight" color={muted} size={18} />}
    </Pressable>
  );
}

/** Centered message with an icon for empty lists and blocked states. */
export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon: IconName;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View className="items-center gap-3 px-6 py-12">
      <IconTile name={icon} tone="default" size={56} />
      <Text className="text-center text-base font-semibold text-foreground">{title}</Text>
      {body ? <Text className="text-center text-sm text-muted">{body}</Text> : null}
      {action}
    </View>
  );
}

/** A number with a label (start page). */
export function StatTile({
  icon,
  tone = 'accent',
  label,
  value,
  onPress,
  testID,
}: {
  icon: IconName;
  tone?: Tone;
  label: string;
  value: string;
  onPress?: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="min-w-[46%] flex-1 gap-3 rounded-2xl border border-border bg-surface p-4 active:bg-surface-secondary"
    >
      <IconTile name={icon} tone={tone} size={36} />
      <View className="gap-0.5">
        <Text className="text-2xl font-semibold text-foreground">{value}</Text>
        <Text className="text-sm text-muted">{label}</Text>
      </View>
    </Pressable>
  );
}

/** Horizontally scrolling single-choice chips (filters). */
export function ChipRow<T extends string>({
  options,
  value,
  onChange,
  testID,
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testID?: string;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerClassName="gap-2 pr-4"
      testID={testID}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            testID={testID ? `${testID}-${option.value}` : undefined}
            onPress={() => onChange(option.value)}
            className={`rounded-full border px-3.5 py-2 ${active ? 'border-accent bg-accent' : 'border-border bg-surface'}`}
          >
            <Text className={`text-sm font-medium ${active ? 'text-accent-foreground' : 'text-foreground'}`}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Round icon button (header actions). */
export function IconButton({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID?: string;
}) {
  const color = useToneColor('foreground');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      onPress={onPress}
      hitSlop={8}
      className="size-10 items-center justify-center rounded-full border border-border bg-surface active:bg-surface-secondary"
    >
      <Icon name={icon} color={color} size={20} />
    </Pressable>
  );
}

/** Screen title row of pushed screens: back button, title and subtitle, optional trailing action. */
export function SubHeader({
  title,
  subtitle,
  onBack,
  action,
  testID,
}: {
  title: string;
  subtitle?: string | null;
  onBack: () => void;
  action?: ReactNode;
  testID?: string;
}) {
  return (
    <View className="flex-row items-center gap-3 py-3">
      <IconButton icon="back" label={messages.detail.back} testID="screen-back" onPress={onBack} />
      <View className="flex-1">
        <Text className="text-lg font-semibold text-foreground" testID={testID} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text className="text-xs text-muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {action}
    </View>
  );
}
