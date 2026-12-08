/**
 * Server-side context of one request (docs/ARCHITECTURE.md §2). Built once per request from the
 * authenticated session; tenant and permission data never come from client input.
 *
 * Identity, organization and permission fields are filled in by Sprint 2–3 (Better Auth, organizations).
 * Until then only the request ID and locale are available.
 */

/** The platform is Turkish-only (ADR-0012). */
export type Locale = 'tr';

export type RequestContext = Readonly<{
  requestId: string;
  locale: Locale;
}>;
