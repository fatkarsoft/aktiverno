import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { problemMessage } from '@/i18n';
import type { ApiResult } from './api';

/** Refresh the focused screen on arrival, foreground and pull. Only the latest read may update the view. */
export function useBookingRead<T>(load: () => Promise<ApiResult<T>>) {
  const sequence = useRef(0);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(async () => {
    const request = ++sequence.current;
    setRefreshing(true);
    try {
      const result = await load();
      if (request !== sequence.current) return;
      setData(result.ok ? result.data : null);
      setError(result.ok ? null : problemMessage(result.problem));
    } catch {
      if (request === sequence.current) {
        setData(null);
        setError(problemMessage({ reason: 'NETWORK' }));
      }
    } finally {
      if (request === sequence.current) setRefreshing(false);
    }
  }, [load]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void refresh();
      });
      return () => {
        sequence.current++;
        sub.remove();
      };
    }, [refresh]),
  );
  return { data, error, refreshing, refresh };
}
