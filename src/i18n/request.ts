import { getRequestConfig } from 'next-intl/server';
import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE, isLocale, resolveLocale, type Locale } from '@/shared/request-context';
import en from './messages/en.json';
import tr from './messages/tr.json';

/**
 * next-intl request configuration (TD-012). The language is not part of the URL: it comes from the
 * NEXT_LOCALE cookie (language switcher), otherwise from Accept-Language, otherwise Turkish.
 */
export const messages = { tr, en } satisfies Record<Locale, typeof tr>;

export default getRequestConfig(async () => {
  const chosen = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = isLocale(chosen) ? chosen : resolveLocale((await headers()).get('accept-language'));
  return { locale, messages: messages[locale], timeZone: 'Europe/Istanbul' };
});
