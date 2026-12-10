import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POST as postResourcePool } from '@/app/api/v1/resource-pools/route';
import { GET as getMe } from '@/app/api/v1/me/route';
import { auth } from '@/infrastructure/authentication/auth';
import { db } from '@/infrastructure/database/client';
import { PASSWORD } from './api-client';
import { BASE_URL, CookieJar, restoreAuth, useTestAuth } from './auth-helpers';
import { organization } from './fixtures';

/**
 * The mobile app (ADR-0017) signs in and writes like the web, but native requests carry no browser `Origin`: they send
 * `expo-origin` with the app's own scheme. Anything else without an Origin stays refused (SECURITY.md §1).
 */
const ip = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250)).join('.')}`;

async function nativeSignIn(email: string, expoOrigin: string | null) {
  const jar = new CookieJar();
  const headers = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': ip() });
  if (expoOrigin) headers.set('expo-origin', expoOrigin);
  const response = await auth().handler(
    new Request(new URL('/api/auth/sign-in/email', BASE_URL), {
      method: 'POST',
      headers,
      body: JSON.stringify({ email, password: PASSWORD }),
    }),
  );
  jar.store(response);
  return { response, jar };
}

const nativeRequest = (jar: CookieJar, method: string, headers: Record<string, string>, body?: unknown) =>
  new Request(`${BASE_URL}/api/v1/test`, {
    method,
    headers: new Headers({ cookie: jar.header(), 'content-type': 'application/json', ...headers }),
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe('mobile app requests (ADR-0017)', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  it('signs in with the app scheme or Expo Go (development) and reads /me with the session cookie', async () => {
    const op = await organization();
    const app = await nativeSignIn(op.email, 'aktiverno://');
    expect(app.response.status).toBe(200);
    expect(app.jar.size).toBeGreaterThan(0);
    const me = await getMe(nativeRequest(app.jar, 'GET', {}));
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ activeOrganizationId: op.organizationId });

    expect((await nativeSignIn(op.email, 'exp://192.168.1.5:8081')).response.status).toBe(200);
  });

  it('refuses a sign-in from an unknown scheme', async () => {
    const op = await organization();
    const refused = await nativeSignIn(op.email, 'evil://x');
    expect(refused.response.status).toBe(403);
    expect(refused.jar.size).toBe(0);
  });

  it('accepts writes with the app origin and refuses writes with no origin at all', async () => {
    const op = await organization();
    const { jar } = await nativeSignIn(op.email, 'aktiverno://');
    const body = { name: 'Mobil havuz', kind: 'ATV', quantity: 3 };

    expect((await postResourcePool(nativeRequest(jar, 'POST', { 'expo-origin': 'aktiverno://' }, body))).status).toBe(
      201,
    );
    const refusals: Record<string, string>[] = [{}, { 'expo-origin': 'evil://x' }, { origin: 'https://evil.example' }];
    for (const headers of refusals) {
      const refused = await postResourcePool(nativeRequest(jar, 'POST', headers, body));
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ reason: 'INVALID_ORIGIN' });
    }
    // A browser Origin wins over the header: a cross-site page cannot borrow the app's header.
    const mixed = await postResourcePool(
      nativeRequest(jar, 'POST', { origin: 'https://evil.example', 'expo-origin': 'aktiverno://' }, body),
    );
    expect(mixed.status).toBe(403);
  });
});
