import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { problemMessage } from '@/i18n';
import type { ApiResult } from './api';

/** Refresh the focused screen on arrival, foreground and pull. Only the latest read may update the view. */
export function useBookingRead<T>(load: (signal: AbortSignal) => Promise<ApiResult<T>>) {
  const current = useRef<AbortController | null>(null);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setRefreshing(true);
    try {
      const result = await load(request.signal);
      if (request.signal.aborted) return;
      if (result.ok) setData(result.data);
      else if ([401, 403, 404].includes(result.problem.status)) setData(null);
      setError(result.ok ? null : problemMessage(result.problem));
      return result.ok ? result.data : undefined;
    } catch {
      if (!request.signal.aborted) {
        setError(problemMessage({ reason: 'NETWORK' }));
      }
    } finally {
      if (!request.signal.aborted) setRefreshing(false);
    }
  }, [load]);
  // Reads belong to the focused screen: a write that settles after the user left (blur aborted the read) does not
  // start a new one; the next focus refreshes instead.
  const focused = useRef(false);
  const refreshIfFocused = useCallback(async () => {
    if (focused.current) return refresh();
  }, [refresh]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void refresh();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refresh();
      });
      return () => {
        focused.current = false;
        current.current?.abort();
        sub.remove();
      };
    }, [refresh]),
  );
  const acceptWrite = (updated: T) => {
    current.current?.abort();
    setData(updated);
    setError(null);
    setRefreshing(false);
  };
  // The pull-to-refresh spinner shows only for a pull: on iOS a RefreshControl that starts out refreshing (the first
  // read) leaves a blank band above the list after the read ends.
  const [pulling, setPulling] = useState(false);
  const pull = useCallback(async () => {
    setPulling(true);
    try {
      await refresh();
    } finally {
      setPulling(false);
    }
  }, [refresh]);
  return { data, error, refreshing, refresh, refreshIfFocused, acceptWrite, pulling, pull };
}
