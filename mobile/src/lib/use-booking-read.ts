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
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refresh();
      });
      return () => {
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
  return { data, error, refreshing, refresh, acceptWrite };
}
