import Constants from 'expo-constants';

/** The web app's dev server port (AGENTS.md §13). */
const DEV_API_PORT = 3030;

/**
 * Base URL of the Aktiverno server. `EXPO_PUBLIC_API_URL` wins (staging/production builds). In development the phone
 * reaches the computer that runs `expo start`, so the API is the same host on the web app's port: Expo Go on the same
 * Wi-Fi as the computer needs no setup.
 */
export function apiBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) {
    // Store builds talk to the server over TLS only: the session token travels with every request (SPR-013-T006).
    if (!__DEV__ && !configured.startsWith('https://')) throw new Error('EXPO_PUBLIC_API_URL must be an https:// URL.');
    return configured.replace(/\/$/, '');
  }
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  if (!host) throw new Error('Set EXPO_PUBLIC_API_URL: the development server address is unknown.');
  return `http://${host}:${DEV_API_PORT}`;
}

/** The organization's time zone: Turkey is UTC+3 all year (ADR-0012: Europe/Istanbul only). */
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Today's date (YYYY-MM-DD) in Europe/Istanbul. */
export function todayInIstanbul(now = new Date()): string {
  return new Date(now.getTime() + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}
