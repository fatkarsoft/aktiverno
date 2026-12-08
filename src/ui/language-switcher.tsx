'use client';

import { Check, Globe02 } from '@untitledui/icons';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { Button as AriaButton } from 'react-aria-components';
import { LOCALE_COOKIE, SUPPORTED_LOCALES, type Locale } from '@/shared/request-context';
import { Dropdown } from '@/ui/components/base/dropdown/dropdown';

/** Stores the chosen language in a cookie (no locale in URLs, TD-012) and re-renders server components. */
export function LanguageSwitcher() {
  const t = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const choose = (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  };
  return (
    <Dropdown.Root>
      <AriaButton
        aria-label={t('language')}
        className="flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-2 text-sm font-semibold text-tertiary outline-focus-ring transition hover:bg-primary_hover hover:text-secondary focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <Globe02 className="size-5" aria-hidden="true" />
        {locale.toUpperCase()}
      </AriaButton>
      <Dropdown.Popover className="w-40">
        <Dropdown.Menu onAction={(key) => choose(key as Locale)}>
          {SUPPORTED_LOCALES.map((item) => (
            <Dropdown.Item
              key={item}
              id={item}
              label={t(`languages.${item}`)}
              icon={item === locale ? Check : undefined}
            />
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown.Root>
  );
}
