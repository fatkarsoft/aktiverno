import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getMe } from '@/app/api/v1/me/route';
import { db } from '@/infrastructure/database/client';
import { setMailerForTests } from '@/infrastructure/email/mailer';
import { authRequest, BASE_URL, CookieJar, linkFrom, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** Identity flows against the real database (SPR-002-T002, T003, T007, T008). */
describe('email + password authentication', () => {
  let outbox: Awaited<ReturnType<typeof useTestAuth>>;
  const password = 'correct-horse-battery';

  beforeAll(async () => {
    outbox = await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const me = (jar?: CookieJar) =>
    getMe(new Request(`${BASE_URL}/api/v1/me`, { headers: jar?.size ? { cookie: jar.header() } : {} }));

  async function signUpAndVerify(email = uniqueEmail()) {
    const jar = new CookieJar();
    await authRequest('/api/auth/sign-up/email', { body: { name: 'Ayşe Yılmaz', email, password } });
    const message = outbox.findLast((m) => m.to === email);
    await authRequest(linkFrom(message), { jar });
    return { email, jar };
  }

  it('signs up without a session and sends a verification email', async () => {
    const email = uniqueEmail();
    const jar = new CookieJar();
    const response = await authRequest('/api/auth/sign-up/email', {
      body: { name: 'Ayşe Yılmaz', email, password },
      jar,
      headers: { 'accept-language': 'tr-TR,tr;q=0.9' },
    });
    expect(response.status).toBe(200);
    expect(jar.size).toBe(0);
    const message = outbox.findLast((m) => m.to === email);
    expect(message?.subject).toContain('doğrulayın');
    expect(linkFrom(message)).toMatch(/^http:\/\/localhost:3000\/api\/auth\/verify-email\?token=/);

    const user = await db().user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerified).toBe(false);
    expect(user.isPlatformAdmin).toBe(false);
    expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // UUIDv7
  });

  it('refuses sign-in until the email is verified', async () => {
    const email = uniqueEmail();
    await authRequest('/api/auth/sign-up/email', { body: { name: 'Ali', email, password } });
    const response = await authRequest('/api/auth/sign-in/email', { body: { email, password } });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
  });

  it('verifies the email, signs the user in and exposes them on /api/v1/me', async () => {
    const { email, jar } = await signUpAndVerify();
    expect(jar.size).toBeGreaterThan(0);
    const response = await me(jar);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-request-id')).toBeTruthy();
    const body = await response.json();
    expect(body).toEqual({
      user: { id: expect.any(String), name: 'Ayşe Yılmaz', email, emailVerified: true, isPlatformAdmin: false },
      memberships: [],
      activeOrganizationId: null,
      permissions: [],
    });
  });

  it('returns a 401 problem on /api/v1/me without a session', async () => {
    const response = await me();
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(await response.json()).toMatchObject({ code: 'UNAUTHENTICATED', instance: '/api/v1/me' });
  });

  it('signs in with the right password only and signs out', async () => {
    const { email } = await signUpAndVerify();
    expect(
      (await authRequest('/api/auth/sign-in/email', { body: { email, password: 'wrong-password-123' } })).status,
    ).toBe(401);

    const jar = new CookieJar();
    const signIn = await authRequest('/api/auth/sign-in/email', { body: { email, password }, jar });
    expect(signIn.status).toBe(200);
    const cookie = signIn.headers.getSetCookie().find((c) => c.startsWith('aktiverno.session_token='));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect((await me(jar)).status).toBe(200);

    const stale = jar.header();
    await authRequest('/api/auth/sign-out', { body: {}, jar });
    const afterSignOut = await getMe(new Request(`${BASE_URL}/api/v1/me`, { headers: { cookie: stale } }));
    expect(afterSignOut.status).toBe(401);
  });

  it('resets the password, revokes old sessions and rejects the old password', async () => {
    const { email, jar: oldSession } = await signUpAndVerify();
    const staleCookie = oldSession.header();
    await authRequest('/api/auth/request-password-reset', {
      body: { email, redirectTo: '/reset-password' },
      headers: { 'accept-language': 'en' },
    });
    const message = outbox.findLast((m) => m.to === email && m.subject.includes('reset'));
    const resetLink = linkFrom(message);
    const redirect = await authRequest(resetLink);
    const token = new URL(redirect.headers.get('location')!, BASE_URL).searchParams.get('token');
    expect(token).toBeTruthy();

    const newPassword = 'a-brand-new-passphrase';
    expect((await authRequest('/api/auth/reset-password', { body: { token, newPassword } })).status).toBe(200);
    expect((await getMe(new Request(`${BASE_URL}/api/v1/me`, { headers: { cookie: staleCookie } }))).status).toBe(401);
    expect((await authRequest('/api/auth/sign-in/email', { body: { email, password } })).status).toBe(401);
    expect((await authRequest('/api/auth/sign-in/email', { body: { email, password: newPassword } })).status).toBe(200);
    // A reset token works only once.
    expect(
      (await authRequest('/api/auth/reset-password', { body: { token, newPassword: 'another-passphrase-1' } })).status,
    ).toBe(400);
  });

  it('still signs up when email delivery fails (the user can request a new link)', async () => {
    setMailerForTests({ send: async () => Promise.reject(new Error('SMTP down')) });
    try {
      const email = uniqueEmail();
      const response = await authRequest('/api/auth/sign-up/email', { body: { name: 'Offline', email, password } });
      expect(response.status).toBe(200);
      expect(await db().user.count({ where: { email } })).toBe(1);
    } finally {
      setMailerForTests({ send: async (message) => void outbox.push(message) });
    }
  });

  it('rejects passwords shorter than 10 characters', async () => {
    const response = await authRequest('/api/auth/sign-up/email', {
      body: { name: 'Short', email: uniqueEmail(), password: 'short1' },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
  });

  it('ignores attempts to self-assign the platform admin flag', async () => {
    const email = uniqueEmail();
    await authRequest('/api/auth/sign-up/email', { body: { name: 'Mallory', email, password, isPlatformAdmin: true } });
    const user = await db().user.findUnique({ where: { email } });
    expect(user?.isPlatformAdmin ?? false).toBe(false);
  });

  it('does not reveal whether an email is already registered on sign-up', async () => {
    const { email } = await signUpAndVerify();
    const before = outbox.length;
    const response = await authRequest('/api/auth/sign-up/email', { body: { name: 'Someone', email, password } });
    expect(response.status).toBe(200);
    expect(outbox.length).toBe(before); // no new verification email for an existing, verified account
    expect(await db().user.count({ where: { email } })).toBe(1);
  });

  it('does not reveal whether an email exists on password reset requests', async () => {
    const known = await authRequest('/api/auth/request-password-reset', {
      body: { email: (await signUpAndVerify()).email, redirectTo: '/reset-password' },
    });
    const unknown = await authRequest('/api/auth/request-password-reset', {
      body: { email: uniqueEmail(), redirectTo: '/reset-password' },
    });
    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(
      await known
        .clone()
        .json()
        .catch(() => ({})),
    );
  });

  it('rejects redirect targets outside the app (open redirect)', async () => {
    const response = await authRequest('/api/auth/request-password-reset', {
      body: { email: uniqueEmail(), redirectTo: 'https://evil.example/steal' },
    });
    expect(response.status).toBe(403);
  });

  it('rejects cookie-authenticated state changes from untrusted origins (CSRF)', async () => {
    const { jar } = await signUpAndVerify();
    const response = await authRequest('/api/auth/sign-out', {
      body: {},
      jar,
      headers: { origin: 'https://evil.example' },
    });
    expect(response.status).toBe(403);
    expect((await me(jar)).status).toBe(200); // session still valid
  });
});
