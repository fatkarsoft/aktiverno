import { db, inTransaction } from '@/infrastructure/database/client';
import { POST as postAdminOrganization } from '@/app/api/v1/admin/organizations/route';
import { findOrCreateUser, issueSetPasswordLink } from '@/modules/identity';
import { authRequest, BASE_URL, CookieJar, uniqueEmail } from './auth-helpers';
import type { EmailMessage } from '@/infrastructure/email/mailer';

/** Shared helpers for /api/v1 integration tests: users, same-origin requests, organizations (ADR-0012 flow). */
export type Handler = (request: Request, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;
export type TestUser = { id: string; email: string; jar: CookieJar };

export const PASSWORD = 'correct-horse-battery';

/** Choose a password through a set-password link, as a new user does. */
export async function setPassword(linkUrl: string, password = PASSWORD) {
  const token = new URL(linkUrl).searchParams.get('token');
  return authRequest('/api/auth/reset-password', { body: { token, newPassword: password } });
}

export async function signIn(email: string, password = PASSWORD) {
  const jar = new CookieJar();
  const response = await authRequest('/api/auth/sign-in/email', { body: { email, password }, jar });
  if (response.status !== 200) throw new Error(`sign-in failed: ${response.status}`);
  return jar;
}

/**
 * A signed-in user without an organization, created the way the platform creates accounts (no public sign-up):
 * account → set-password link → password → sign-in. `_outbox` is unused and kept for call-site compatibility.
 */
export async function verifiedUser(_outbox?: EmailMessage[], name = 'Test User'): Promise<TestUser> {
  const email = uniqueEmail();
  const { userId } = await inTransaction((tx) => findOrCreateUser(tx, { name, email }));
  const link = await issueSetPasswordLink(userId);
  const reset = await setPassword(link.url);
  if (reset.status !== 200) throw new Error(`set password failed: ${reset.status}`);
  return { id: userId, email, jar: await signIn(email) };
}

let admin: Promise<TestUser> | undefined;
/** A platform admin (one per test file). */
export function platformAdmin(): Promise<TestUser> {
  admin ??= (async () => {
    const user = await verifiedUser(undefined, 'Platform Admin');
    await db().user.update({ where: { id: user.id }, data: { isPlatformAdmin: true } });
    return user;
  })();
  return admin;
}

export function call(
  handler: Handler,
  jar: CookieJar,
  init: { method?: string; body?: unknown; id?: string; query?: string; params?: Record<string, string> } = {},
) {
  const headers = new Headers({ cookie: jar.header(), origin: BASE_URL });
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  return handler(
    new Request(`${BASE_URL}/api/v1/test${init.query ? `?${init.query}` : ''}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
    {
      params: Promise.resolve<Record<string, string>>({ ...(init.id ? { id: init.id } : {}), ...init.params }),
    },
  );
}

/** The platform admin creates an organization with `owner` (an existing user without organization) as its owner. */
export async function createOrganization(
  owner: { email: string },
  overrides: Partial<{ name: string; kind: 'PROVIDER' | 'AGENCY' }> = {},
) {
  const response = await call(postAdminOrganization, (await platformAdmin()).jar, {
    body: {
      name: overrides.name ?? `Org ${Math.random().toString(36).slice(2, 8)}`,
      legalName: 'Test Ltd.',
      kind: overrides.kind ?? 'PROVIDER',
      owner: { name: 'Owner', email: owner.email },
    },
  });
  if (response.status !== 201) throw new Error(`organization create failed: ${response.status}`);
  return (await response.json()) as { organizationId: string };
}
