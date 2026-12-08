/**
 * Server-side context of one request (docs/ARCHITECTURE.md §2). Built once per request from the
 * authenticated session; tenant and permission data never come from client input.
 *
 * Identity, organization and permission fields are filled in by Sprint 2–3 (Better Auth, organizations).
 * Until then only the request ID and locale are available.
 */

export type Locale = 'tr' | 'en';

export const SUPPORTED_LOCALES: readonly Locale[] = ['tr', 'en'];
export const DEFAULT_LOCALE: Locale = 'tr';

export type RequestContext = Readonly<{
  requestId: string;
  locale: Locale;
}>;

/** Cookie holding the user's chosen UI language (set by the language switcher; next-intl's default name). */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value);

/** Read one cookie value from a `Cookie` header. */
function cookieValue(cookieHeader: string | null | undefined, name: string): string | undefined {
  for (const part of cookieHeader?.split(';') ?? []) {
    const [key, ...rest] = part.trim().split('=');
    if (key !== name) continue;
    try {
      return decodeURIComponent(rest.join('='));
    } catch {
      return undefined; // malformed encoding → treated as absent
    }
  }
  return undefined;
}

/** The request's language: the chosen-language cookie if valid, otherwise `Accept-Language`, otherwise Turkish. */
export function localeFromHeaders(headers: Headers): Locale {
  const chosen = cookieValue(headers.get('cookie'), LOCALE_COOKIE);
  return isLocale(chosen) ? chosen : resolveLocale(headers.get('accept-language'));
}

/** Pick the first supported language from an `Accept-Language` header. */
export function resolveLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const ranked = acceptLanguage
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      const weight = q ? Number(q.trim().slice(2)) : 1;
      return { language: tag.toLowerCase().split('-')[0] ?? '', weight: Number.isFinite(weight) ? weight : 0 };
    })
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => b.weight - a.weight);
  const match = ranked.find((entry) => (SUPPORTED_LOCALES as readonly string[]).includes(entry.language));
  return (match?.language as Locale | undefined) ?? DEFAULT_LOCALE;
}
