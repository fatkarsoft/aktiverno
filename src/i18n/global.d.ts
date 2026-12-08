import type tr from './messages/tr.json';

/** Type-safe message keys for next-intl (Turkish-only catalog, ADR-0012). */
declare module 'next-intl' {
  interface AppConfig {
    Locale: 'tr';
    Messages: typeof tr;
  }
}
