import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { bookingIdOf, Notifications, registerForPush } from './push';

/**
 * While signed in to an organization: register this phone for push once per session, and open the booking a tapped
 * notification points to (also when the tap started the app).
 */
export function usePush(enabled: boolean, sessionKey: string | null) {
  const router = useRouter();
  const registeredFor = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !sessionKey || registeredFor.current === sessionKey) return;
    registeredFor.current = sessionKey;
    void registerForPush().then((outcome) => {
      if (__DEV__ && outcome !== 'registered') console.info(`[push] not registered: ${outcome}`);
    });
  }, [enabled, sessionKey]);

  useEffect(() => {
    const N = Notifications;
    if (!enabled || !N) return;
    const open = (response: Parameters<typeof bookingIdOf>[0]) => {
      const id = bookingIdOf(response);
      if (id) router.push({ pathname: '/booking/[id]', params: { id } });
    };
    void N.getLastNotificationResponseAsync().then((last) => {
      if (last) {
        open(last);
        void N.clearLastNotificationResponseAsync();
      }
    });
    const sub = N.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [enabled, router]);
}
