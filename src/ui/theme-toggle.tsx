'use client';

import { Moon01, Sun } from '@untitledui/icons';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Button as AriaButton } from 'react-aria-components';

/** Switches between light and dark mode (preference stored by next-themes; defaults to the system setting). */
export function ThemeToggle() {
  const t = useTranslations('common.theme');
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === 'dark';
  return (
    <AriaButton
      aria-label={t('toggle')}
      onPress={() => setTheme(dark ? 'light' : 'dark')}
      className="flex cursor-pointer items-center rounded-lg p-2 text-fg-quaternary outline-focus-ring transition hover:bg-primary_hover hover:text-fg-quaternary_hover focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      <Sun className="hidden size-5 dark:block" aria-hidden="true" />
      <Moon01 className="size-5 dark:hidden" aria-hidden="true" />
    </AriaButton>
  );
}
