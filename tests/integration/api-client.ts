import { db } from '@/infrastructure/database/client';
import { POST as postOrganization } from '@/app/api/v1/organizations/route';
import { authRequest, BASE_URL, CookieJar, linkFrom, uniqueEmail } from './auth-helpers';
import type { EmailMessage } from '@/infrastructure/email/mailer';

/** Shared helpers for /api/v1 integration tests: verified users, same-origin requests, organizations. */
export type Handler = (request: Request, segment?: { params?: Promise<Record<string, string>> }) => Promise<Response>;

export async function verifiedUser(outbox: EmailMessage[], name = 'Test User') {
  const email = uniqueEmail();
  const jar = new CookieJar();
  await authRequest('/api/auth/sign-up/email', { body: { name, email, password: 'correct-horse-battery' } });
  await authRequest(linkFrom(outbox.findLast((m) => m.to === email)), { jar });
  const { id } = await db().user.findUniqueOrThrow({ where: { email }, select: { id: true } });
  return { id, email, jar };
}

export function call(
  handler: Handler,
  jar: CookieJar,
  init: { method?: string; body?: unknown; id?: string; query?: string } = {},
) {
  const headers = new Headers({ cookie: jar.header(), origin: BASE_URL });
  if (init.body !== undefined) headers.set('content-type', 'application/json');
  return handler(
    new Request(`${BASE_URL}/api/v1/test${init.query ? `?${init.query}` : ''}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
    { params: Promise.resolve<Record<string, string>>(init.id ? { id: init.id } : {}) },
  );
}

export async function createOrganization(
  jar: CookieJar,
  overrides: Partial<{ name: string; capabilities: string[]; timeZone: string }> = {},
) {
  const response = await call(postOrganization, jar, {
    body: {
      name: overrides.name ?? `Org ${Math.random().toString(36).slice(2, 8)}`,
      legalName: 'Test Ltd.',
      capabilities: overrides.capabilities ?? ['OPERATOR'],
      country: 'TR',
      timeZone: overrides.timeZone ?? 'Europe/Istanbul',
      defaultCurrency: 'TRY',
      defaultLocale: 'tr',
    },
  });
  if (response.status !== 201) throw new Error(`organization create failed: ${response.status}`);
  return (await response.json()) as { organizationId: string };
}
