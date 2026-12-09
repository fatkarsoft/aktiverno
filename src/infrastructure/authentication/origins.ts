/**
 * Origins the app accepts for sign-in and for cookie-authenticated writes (CSRF, SECURITY.md §1).
 * Production: only `BETTER_AUTH_URL`. Development also accepts the local dev server, so a tunnel address in
 * `BETTER_AUTH_URL` (README "Opening the dev server through a tunnel") does not lock out http://localhost:3030.
 */
export const DEV_LOCAL_ORIGINS = ['http://localhost:3030', 'http://127.0.0.1:3030'] as const;

export function appOrigins(baseURL: string, production: boolean): string[] {
  const base = new URL(baseURL).origin;
  return production ? [base] : [...new Set([base, ...DEV_LOCAL_ORIGINS])];
}
