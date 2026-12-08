'use client';

import { createAuthClient } from 'better-auth/react';
import type { AuthFailure } from './auth-errors';

/** Browser client for the Better Auth endpoints under /api/auth (same origin). */
export const authClient = createAuthClient();

/** Options for a client call that records `X-Retry-After` so a 429 can say how long to wait. */
export function withRetryAfter() {
  const failure: { retryAfter: string | null } = { retryAfter: null };
  return {
    failure,
    fetchOptions: {
      onError: (context: { response: Response }) => {
        failure.retryAfter = context.response.headers.get('X-Retry-After');
      },
    },
  };
}

export const toFailure = (
  error: { code?: string | undefined; status?: number | undefined },
  retryAfter: string | null,
): AuthFailure => ({
  code: error.code,
  status: error.status,
  retryAfter,
});
