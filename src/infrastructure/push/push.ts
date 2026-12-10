import { Expo, type ExpoPushMessage } from 'expo-server-sdk';
import { serverEnv } from '@/config/env';

/**
 * Push notifications through the Expo push service (ADR-0017, SPR-015-T006). A narrow interface keeps callers
 * independent of the SDK and lets tests capture messages. Messages never carry personal data (guest names, phones):
 * Expo staff may see contents while debugging their service. A push is a hint; the app reloads from the API.
 */
export type PushMessage = { to: string; title: string; body: string; data: Record<string, string> };

/** Per message: delivered to Expo, or the token is no longer valid (the app was removed or signed out of push). */
export type PushResult = { token: string; status: 'ok' | 'invalid-token' | 'error'; error?: string };

export interface PushSender {
  send(messages: PushMessage[]): Promise<PushResult[]>;
}

export function createExpoPushSender(accessToken?: string): PushSender {
  const expo = new Expo(accessToken ? { accessToken } : {});
  return {
    async send(messages) {
      const results: PushResult[] = [];
      const valid = messages.filter((m) => {
        if (Expo.isExpoPushToken(m.to)) return true;
        results.push({ token: m.to, status: 'invalid-token' });
        return false;
      });
      const payload: ExpoPushMessage[] = valid.map((m) => ({ ...m, sound: 'default', priority: 'high' }));
      for (const chunk of expo.chunkPushNotifications(payload)) {
        const tickets = await expo.sendPushNotificationsAsync(chunk);
        tickets.forEach((ticket, i) => {
          const token = chunk[i]?.to as string;
          if (ticket.status === 'ok') results.push({ token, status: 'ok' });
          else
            results.push({
              token,
              status: ticket.details?.error === 'DeviceNotRegistered' ? 'invalid-token' : 'error',
              error: ticket.details?.error ?? 'PushError',
            });
        });
      }
      return results;
    },
  };
}

let current: PushSender | undefined;

export function pushSender(): PushSender {
  current ??= createExpoPushSender(serverEnv().EXPO_ACCESS_TOKEN);
  return current;
}

/** Test helper: replace the process-wide sender (e.g. with an in-memory capture). */
export function setPushSenderForTests(replacement: PushSender | undefined): void {
  current = replacement;
}
