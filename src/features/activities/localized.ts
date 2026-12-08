import type { LocalizedTextView } from '@/modules/catalog/contracts/views';

/** Text in the UI language, falling back to the other language. */
export const pick = (text: LocalizedTextView | null | undefined, locale: string) =>
  (locale === 'en' ? (text?.en ?? text?.tr) : (text?.tr ?? text?.en)) ?? '';
