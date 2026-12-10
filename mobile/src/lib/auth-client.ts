import { expoClient } from '@better-auth/expo/client';
import { createAuthClient } from 'better-auth/react';
import * as SecureStore from 'expo-secure-store';
import { apiBaseUrl } from './config';

/**
 * Better Auth client for the app (ADR-0017): the same accounts and sessions as the web. The session cookie is kept in
 * the device's secure storage and sent by `api()` on every `/api/v1` request.
 */
export const authClient = createAuthClient({
  baseURL: apiBaseUrl(),
  plugins: [
    expoClient({
      scheme: 'aktiverno',
      storagePrefix: 'aktiverno',
      cookiePrefix: 'aktiverno', // the server's `advanced.cookiePrefix`
      storage: SecureStore,
    }),
  ],
});
