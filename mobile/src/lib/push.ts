import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';

/**
 * Push notifications (ADR-0017, SPR-015-T006). The phone registers its Expo push token for the signed-in session
 * (`POST /api/v1/me/devices`); the server pushes the same booking events as the emails, with the booking number only.
 * A push is a hint: tapping it opens the booking, which loads from the API.
 *
 * Not available in Expo Go (SDK 53+) or on simulators/emulators without Google Play services: our own development or
 * store build is needed, linked to an EAS project (`extra.eas.projectId`, from `npx eas init`).
 */

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/**
 * Loaded only outside Expo Go: there the module logs an error on Android (push was removed from Expo Go), which would
 * cover the screen in development and in UI tests.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- conditional native module
export const Notifications: typeof NotificationsModule | null = inExpoGo ? null : require('expo-notifications');

// Foreground notifications are shown like background ones.
Notifications?.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushUnavailable = 'expo-go' | 'simulator' | 'no-project' | 'denied' | 'error';

const projectId = (): string | undefined =>
  (Constants.expoConfig?.extra?.eas as { projectId?: string } | undefined)?.projectId ?? Constants.easConfig?.projectId;

/** Ask for permission, get this install's Expo push token and register it. Never throws. */
export async function registerForPush(): Promise<'registered' | PushUnavailable> {
  try {
    if (!Notifications) return 'expo-go';
    if (!Device.isDevice) return 'simulator';
    const id = projectId();
    if (!id) return 'no-project';
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('bookings', {
        name: 'Randevular',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return 'denied';
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    const result = await api('/me/devices', {
      method: 'POST',
      body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
    });
    return result.ok ? 'registered' : 'error';
  } catch (error) {
    if (__DEV__) console.warn('[push] registration failed', error);
    return 'error';
  }
}

/** Stop push to this phone before signing out (the server also drops it with the session). Never throws. */
export async function unregisterPush(): Promise<void> {
  try {
    if (!Notifications) return;
    await api('/me/devices', { method: 'DELETE' });
  } catch {
    // The session's deletion removes the device on the server anyway.
  }
}

/** The booking a notification points to (`data.bookingId` set by the server). */
export function bookingIdOf(response: NotificationsModule.NotificationResponse | null): string | null {
  const id = response?.notification.request.content.data?.bookingId;
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}
