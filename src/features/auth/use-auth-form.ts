'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { authErrorMessage, type AuthErrorMessage, type AuthFailure } from './auth-errors';

/** Pending state + translated error for one auth form. */
export function useAuthForm() {
  const t = useTranslations('auth.errors');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AuthErrorMessage | null>(null);

  const messageOf = (value: AuthErrorMessage | null) => (value?.kind === 'message' ? t(value.key, value.values) : null);

  return {
    pending,
    error,
    errorText: messageOf(error),
    clearError: () => setError(null),
    fail: (failure: AuthFailure) => setError(authErrorMessage(failure)),
    /** Run `task` with pending state; unexpected exceptions (network) show the generic message. */
    async run(task: () => Promise<void>) {
      setPending(true);
      setError(null);
      try {
        await task();
      } catch {
        setError({ kind: 'message', key: 'generic' });
      } finally {
        setPending(false);
      }
    },
  };
}
