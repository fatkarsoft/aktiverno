import { getRequestConfig } from 'next-intl/server';
import { TIME_ZONE } from '@/shared/locale';
import tr from './messages/tr.json';

/**
 * next-intl configuration (TD-012). The platform is Turkish-only (ADR-0012): next-intl is kept as the single message
 * catalog and for date/number formatting, with one locale and the Turkey time zone.
 */
export default getRequestConfig(async () => ({ locale: 'tr', messages: tr, timeZone: TIME_ZONE }));
