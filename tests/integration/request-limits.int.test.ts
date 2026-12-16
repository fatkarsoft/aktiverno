import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POST as authPost } from '@/app/api/auth/[...all]/route';
import { PATCH as patchOrganization } from '@/app/api/v1/organization/route';
import { db } from '@/infrastructure/database/client';
import { PASSWORD, verifiedUser } from './api-client';
import { authRequest, BASE_URL, CookieJar, randomIp, restoreAuth, useTestAuth } from './auth-helpers';
import { organization } from './fixtures';

/** SPR-013-T006: request body limits on /api/v1 and /api/auth, and profile name limits on Better Auth's update-user. */
describe('request limits', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const throughRoute = (path: string, body: string, jar?: CookieJar) =>
    authPost(
      new Request(new URL(path, BASE_URL), {
        method: 'POST',
        headers: {
          origin: BASE_URL,
          'content-type': 'application/json',
          'x-forwarded-for': randomIp(),
          ...(jar?.size ? { cookie: jar.header() } : {}),
        },
        body,
      }),
    );

  it('signs in through the auth route and refuses oversized auth bodies', async () => {
    const user = await verifiedUser();
    const ok = await throughRoute('/api/auth/sign-in/email', JSON.stringify({ email: user.email, password: PASSWORD }));
    expect(ok.status).toBe(200);
    const big = await throughRoute(
      '/api/auth/sign-in/email',
      JSON.stringify({ email: user.email, password: 'x'.repeat(20 * 1024) }),
    );
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('refuses oversized /api/v1 bodies before reading them', async () => {
    const owner = await organization();
    const response = await patchOrganization(
      new Request(`${BASE_URL}/api/v1/organization`, {
        method: 'PATCH',
        headers: { cookie: owner.jar.header(), origin: BASE_URL, 'content-type': 'application/json' },
        body: JSON.stringify({ legalName: 'x'.repeat(70 * 1024) }),
      }),
    );
    expect(response.status).toBe(413);
    expect(await response.json()).toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('keeps user names as short as staff-entered names', async () => {
    const user = await verifiedUser();
    const rename = (name: string) => authRequest('/api/auth/update-user', { body: { name }, jar: user.jar });
    expect((await rename('x'.repeat(121))).status).toBe(400);
    expect((await rename('   ')).status).toBe(400);
    expect((await rename('Ayşe Kaya')).status).toBe(200);
    expect((await db().user.findUniqueOrThrow({ where: { id: user.id } })).name).toBe('Ayşe Kaya');
  });
});
