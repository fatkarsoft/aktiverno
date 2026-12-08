import type { Locale } from '@/shared/request-context';
import type tr from './messages/tr.json';

/** Type-safe message keys and locales for next-intl (Turkish is the reference catalog). */
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof tr;
  }
}
