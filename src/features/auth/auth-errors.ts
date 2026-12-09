import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/shared/password-policy';

/** A Better Auth client error (`{ error }` of a failed call) plus the response's `X-Retry-After` header. */
export type AuthFailure = { code?: string | undefined; status?: number | undefined; retryAfter?: string | null };

/** A translatable outcome: a key under `auth.errors` (or a special case) and its ICU values. */
export type AuthErrorMessage =
  | { kind: 'notVerified' }
  | { kind: 'invalidToken' }
  | {
      kind: 'message';
      key:
        | 'invalidCredentials'
        | 'accountDisabled'
        | 'rateLimited'
        | 'passwordTooShort'
        | 'passwordTooLong'
        | 'invalidEmail'
        | 'generic';
      values?: Record<string, number>;
    };

/**
 * Map an auth API failure to what the screen shows. Messages never reveal whether an account exists
 * (sign-up and reset requests succeed for unknown emails; sign-in failures are one generic message).
 */
export function authErrorMessage(failure: AuthFailure): AuthErrorMessage {
  if (failure.status === 429) {
    const seconds = Number(failure.retryAfter);
    return {
      kind: 'message',
      key: 'rateLimited',
      values: { seconds: Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 60 },
    };
  }
  switch (failure.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return { kind: 'message', key: 'invalidCredentials' };
    // Raised only after the password was verified (session hook), so it reveals nothing to a guesser.
    case 'ACCOUNT_DISABLED':
      return { kind: 'message', key: 'accountDisabled' };
    case 'EMAIL_NOT_VERIFIED':
      return { kind: 'notVerified' };
    case 'INVALID_TOKEN':
      return { kind: 'invalidToken' };
    case 'PASSWORD_TOO_SHORT':
      return { kind: 'message', key: 'passwordTooShort', values: { min: PASSWORD_MIN_LENGTH } };
    case 'PASSWORD_TOO_LONG':
      return { kind: 'message', key: 'passwordTooLong', values: { max: PASSWORD_MAX_LENGTH } };
    case 'INVALID_EMAIL':
      return { kind: 'message', key: 'invalidEmail' };
    default:
      return { kind: 'message', key: 'generic' };
  }
}

/**
 * Where to go after sign-in: only same-origin absolute paths (no protocol-relative `//host`, no backslash
 * tricks, no API routes); anything else goes home. Prevents open redirects via `?next=`.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  let url: URL;
  try {
    url = new URL(next, 'http://aktiverno.invalid');
  } catch {
    return '/';
  }
  // Validate the normalized result: dot segments can turn `/a/..//host` into `//host` or `/x/../api/...` into `/api/...`.
  const path = url.pathname;
  if (url.origin !== 'http://aktiverno.invalid' || path.startsWith('//') || path.includes('\\')) return '/';
  if (path === '/api' || path.startsWith('/api/')) return '/';
  return `${path}${url.search}${url.hash}`;
}
