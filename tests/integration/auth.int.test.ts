import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getMe } from '@/app/api/v1/me/route';
import { db, inTransaction } from '@/infrastructure/database/client';
import { findOrCreateUser, issueSetPasswordLink } from '@/modules/identity';
import { setPassword, signIn } from './api-client';
import { authRequest, BASE_URL, CookieJar, linkFrom, restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** Identity flows against the real database (SPR-002-T002, T003, T007, T008; platform-managed accounts, ADR-0012). */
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

  /** A platform-created account with a password (ADR-0012: no public sign-up). */
  async function signUpAndVerify(email = uniqueEmail()) {
    const { userId } = await inTransaction((tx) => findOrCreateUser(tx, { name: 'Ayşe Yılmaz', email }));
    await setPassword((await issueSetPasswordLink(userId)).url, password);
    return { email, userId, jar: await signIn(email, password) };
  }

  it('has no public sign-up', async () => {
    const email = uniqueEmail();
    const response = await authRequest('/api/auth/sign-up/email', { body: { name: 'Ayşe Yılmaz', email, password } });
    expect(response.status).toBe(400);
    expect(await db().user.count({ where: { email } })).toBe(0);
    expect(outbox.some((m) => m.to === email)).toBe(false);
  });

  it('lets a created account choose its password once through the set-password link', async () => {
    const email = uniqueEmail();
    const { userId } = await inTransaction((tx) =>
      findOrCreateUser(tx, { name: 'Yeni Kişi', email: ` ${email.toUpperCase()} ` }),
    );
    const user = await db().user.findUniqueOrThrow({ where: { id: userId } });
    expect(user).toMatchObject({ email, emailVerified: true, isPlatformAdmin: false });
    expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/); // UUIDv7
    // no password yet: sign-in fails
    expect((await authRequest('/api/auth/sign-in/email', { body: { email, password } })).status).toBe(401);

    const first = await issueSetPasswordLink(userId);
    expect(first.url).toMatch(/^http:\/\/localhost:3000\/set-password\?token=[\w-]{43}$/);
    const second = await issueSetPasswordLink(userId);
    expect((await setPassword(first.url, password)).status).toBe(400); // replaced by the newer link
    expect((await setPassword(second.url, 'short1')).status).toBe(400); // password policy applies
    expect((await setPassword(second.url, password)).status).toBe(200);
    expect((await setPassword(second.url, 'another-passphrase-1')).status).toBe(400); // used once
    expect((await authRequest('/api/auth/sign-in/email', { body: { email, password } })).status).toBe(200);
    // an account with a password cannot get a new link (no takeover by whoever issues links)
    await expect(issueSetPasswordLink(userId)).rejects.toMatchObject({
      code: 'CONFLICT',
      extensions: { reason: 'PASSWORD_ALREADY_SET' },
    });
  });

  it('exposes the signed-in user on /api/v1/me', async () => {
    const { email, jar } = await signUpAndVerify();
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
    });
    const message = outbox.findLast((m) => m.to === email && m.subject.includes('şifre sıfırlama'));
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

  it('ignores attempts to self-assign the platform admin flag', async () => {
    const { userId, jar } = await signUpAndVerify();
    await authRequest('/api/auth/update-user', { body: { name: 'Mallory', isPlatformAdmin: true }, jar });
    expect((await db().user.findUniqueOrThrow({ where: { id: userId } })).isPlatformAdmin).toBe(false);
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
