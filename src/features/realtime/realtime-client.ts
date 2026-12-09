'use client';

import { Pubb, type Channel } from '@pubb/sdk';
import { useEffect, useRef, useState } from 'react';

/**
 * Browser side of realtime refresh (ADR-0010, S9): one Pubb connection per tab, created lazily in an effect (never during
 * SSR). Events only say "something changed"; screens refetch from the API. A channel counts as live only after Pubb
 * confirmed the subscription: without NEXT_PUBLIC_PUBB_APP_KEY, when channel auth is refused (e.g. 503, realtime not
 * configured on the server) or while disconnected, callers fall back to polling.
 */
type Handler = (event: string, data: unknown) => void;
type Entry = { channel: Channel; count: number; live: boolean; listeners: Set<(live: boolean) => void> };

let client: Pubb | null | undefined;
const entries = new Map<string, Entry>();

const setLive = (entry: Entry, live: boolean) => {
  entry.live = live;
  for (const listener of entry.listeners) listener(live);
};

function pubb(): Pubb | null {
  if (client !== undefined) return client;
  const key = process.env.NEXT_PUBLIC_PUBB_APP_KEY;
  if (!key || typeof window === 'undefined') return (client = null);
  client = new Pubb(key, {
    ...(process.env.NEXT_PUBLIC_PUBB_WS_HOST ? { wsHost: process.env.NEXT_PUBLIC_PUBB_WS_HOST } : {}),
    authEndpoint: '/api/realtime/auth',
  });
  client.onConnectionStateChange((state) => {
    // Subscriptions are confirmed again after a reconnect; until then nothing is live.
    if (state !== 'connected') for (const entry of entries.values()) setLive(entry, false);
  });
  client.connect();
  return client;
}

function entryFor(p: Pubb, channelName: string): Entry {
  let entry = entries.get(channelName);
  if (!entry) {
    const channel = p.subscribe(channelName);
    const created: Entry = { channel, count: 0, live: false, listeners: new Set() };
    channel.bind('pubb:subscription_succeeded', () => setLive(created, true));
    channel.bind('pubb:subscription_error', () => setLive(created, false));
    entries.set(channelName, created);
    entry = created;
  }
  return entry;
}

/**
 * Listen to events of a private channel while mounted. `onEvent` may change between renders. Returns whether the
 * channel is live (false → the caller should poll).
 */
export function useRealtime(channelName: string | null, events: readonly string[], onEvent: Handler): boolean {
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  const [live, setLiveState] = useState(false);
  const eventsKey = events.join(',');

  useEffect(() => {
    const p = pubb();
    if (!p || !channelName) return;
    const entry = entryFor(p, channelName);
    entry.count += 1;
    const listener = (value: boolean) => setLiveState(value);
    entry.listeners.add(listener);
    queueMicrotask(() => setLiveState(entry.live));
    const callbacks = eventsKey.split(',').map((event) => {
      const callback = (data: unknown) => handler.current(event, data);
      entry.channel.bind(event, callback);
      return [event, callback] as const;
    });
    return () => {
      entry.listeners.delete(listener);
      for (const [event, callback] of callbacks) entry.channel.unbind(event, callback);
      entry.count -= 1;
      if (entry.count === 0) {
        entries.delete(channelName);
        p.unsubscribe(channelName);
      }
    };
  }, [channelName, eventsKey]);

  return live;
}

/** `data` of a Pubb message may arrive as a JSON string; return it as an object. */
export function eventData(data: unknown): Record<string, unknown> {
  if (typeof data === 'string') {
    try {
      const parsed: unknown = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
}
