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

/**
 * The mobile app's own origins (ADR-0017): its URL scheme in every environment, and Expo Go (`exp://<computer>:8081`)
 * outside production. Native requests carry this in the `expo-origin` header instead of a browser `Origin`.
 */
export const APP_SCHEME_ORIGIN = 'aktiverno://';
export const EXPO_GO_ORIGIN = 'exp://';

export function nativeAppOrigins(production: boolean): string[] {
  return production ? [APP_SCHEME_ORIGIN] : [APP_SCHEME_ORIGIN, EXPO_GO_ORIGIN];
}

/** Whether an `expo-origin` value is one of the app's own origins (no control characters, known scheme). */
export function isNativeAppOrigin(value: string, production: boolean): boolean {
  if (/[\u0000-\u001f\u007f-\u009f\s]/.test(value)) return false;
  return nativeAppOrigins(production).some((origin) => value.toLowerCase().startsWith(origin));
}
