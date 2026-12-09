'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useRealtime } from './realtime-client';

const POLL_MS = 60_000;
const DEBOUNCE_MS = 400;

/**
 * Keeps server-rendered screens current (S9): when the organization's bookings or availability change, re-render the
 * page (client state such as form input is kept). On reconnect it refreshes once (events may have been missed), and
 * while there is no realtime connection it polls every minute when the tab is visible.
 */
export function RealtimeRefresher({ organizationId }: { organizationId: string }) {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => router.refresh(), DEBOUNCE_MS);
  };
  const connected = useRealtime(`private-org-${organizationId}`, ['booking.changed', 'availability.changed'], refresh);

  const everConnected = useRef(false);
  useEffect(() => {
    if (connected) {
      // Reconnected after a drop: catch up on anything missed while offline.
      if (everConnected.current) router.refresh();
      everConnected.current = true;
      return;
    }
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, POLL_MS);
    return () => clearInterval(interval);
  }, [connected, router]);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  return null;
}
