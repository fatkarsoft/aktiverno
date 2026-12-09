import { describe, expect, it } from 'vitest';
import { authErrorMessage, safeNextPath } from './auth-errors';

describe('authErrorMessage', () => {
  it('maps rate limiting with the retry delay', () => {
    expect(authErrorMessage({ status: 429, retryAfter: '42' })).toEqual({
      kind: 'message',
      key: 'rateLimited',
      values: { seconds: 42 },
    });
    expect(authErrorMessage({ status: 429, retryAfter: null })).toMatchObject({ values: { seconds: 60 } });
  });

  it('maps known Better Auth codes and falls back to a generic message', () => {
    expect(authErrorMessage({ code: 'INVALID_EMAIL_OR_PASSWORD', status: 401 })).toMatchObject({
      key: 'invalidCredentials',
    });
    expect(authErrorMessage({ code: 'EMAIL_NOT_VERIFIED', status: 403 })).toEqual({ kind: 'notVerified' });
    expect(authErrorMessage({ code: 'ACCOUNT_DISABLED', status: 403 })).toEqual({
      kind: 'message',
      key: 'accountDisabled',
    });
    expect(authErrorMessage({ code: 'INVALID_TOKEN', status: 400 })).toEqual({ kind: 'invalidToken' });
    expect(authErrorMessage({ code: 'PASSWORD_TOO_SHORT' })).toMatchObject({
      key: 'passwordTooShort',
      values: { min: 10 },
    });
    expect(authErrorMessage({ code: 'SOMETHING_ELSE', status: 500 })).toMatchObject({ key: 'generic' });
  });
});

describe('safeNextPath', () => {
  it('keeps same-origin paths', () => {
    expect(safeNextPath('/bookings?date=2026-12-08#top')).toBe('/bookings?date=2026-12-08#top');
  });

  it.each([
    null,
    '',
    'https://evil.example',
    '//evil.example',
    '/\\evil.example',
    '\\\\evil',
    'javascript:alert(1)',
    '/api/auth/sign-out',
    '/a/..//evil.example',
    '/.//evil.example',
    '/foo/../api/auth/sign-out',
    '/%2e%2e//evil.example',
  ])('rejects %s', (next) => {
    expect(safeNextPath(next)).toBe('/');
  });
});
