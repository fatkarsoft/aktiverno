import { vi } from 'vitest';
import { resetServerEnvForTests } from '@/config/env';
import { auth, resetAuthForTests } from '@/infrastructure/authentication/auth';
import { setMailerForTests, type EmailMessage } from '@/infrastructure/email/mailer';
import { uuidv7 } from '@/shared/ids';

export const BASE_URL = 'http://localhost:3000';

/**
 * Stub every required server variable (src/config/env.ts) so tests never depend on a developer's `.env`
 * — CI provides only the database URLs.
 */
export function stubServerEnv(databaseUrl: string) {
  vi.stubEnv('DATABASE_URL', databaseUrl);
  vi.stubEnv('BETTER_AUTH_SECRET', 'integration-test-secret-0123456789abcdef');
  vi.stubEnv('BETTER_AUTH_URL', BASE_URL);
  vi.stubEnv('SMTP_URL', 'smtp://127.0.0.1:1025');
  vi.stubEnv('EMAIL_FROM', 'Aktiverno <test@example.com>');
  vi.stubEnv('NODE_ENV', 'test');
  resetServerEnvForTests();
}

/** Point the app at the test database and capture outgoing emails instead of sending them. */
export async function useTestAuth(databaseUrl: string, options: { redisUrl?: string } = {}) {
  const outbox: EmailMessage[] = [];
  stubServerEnv(databaseUrl);
  vi.stubEnv('REDIS_URL', options.redisUrl ?? '');
  resetServerEnvForTests();
  await resetAuthForTests();
  setMailerForTests({ send: async (message) => void outbox.push(message) });
  return outbox;
}

export async function restoreAuth() {
  setMailerForTests(undefined);
  await resetAuthForTests();
  vi.unstubAllEnvs();
  resetServerEnvForTests();
}

export const uniqueEmail = () => `user-${uuidv7()}@example.com`;

// Random start so reruns within a rate-limit window never reuse an IP from the previous run.
let ipCounter = Math.floor(Math.random() * 50_000);
/** Distinct private-range IPv4 addresses for test clients. */
export const randomIp = () => {
  ipCounter += 1;
  return `10.${Math.floor(ipCounter / 62_500) % 250}.${Math.floor(ipCounter / 250) % 250}.${(ipCounter % 250) + 1}`;
};

/** Minimal cookie jar: keeps the latest value of each cookie from Set-Cookie headers. */
export class CookieJar {
  private cookies = new Map<string, string>();
  store(response: Response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair = ''] = header.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1);
      if (/max-age=0/i.test(header) || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
  get size() {
    return this.cookies.size;
  }
}

/** Call a Better Auth endpoint through its HTTP handler, like the /api/auth/* route does. */
export async function authRequest(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; jar?: CookieJar; headers?: Record<string, string> } = {},
): Promise<Response> {
  // Each call gets its own client IP unless the test pins one, so per-IP rate limits only apply where tested.
  const headers = new Headers({ origin: BASE_URL, 'x-forwarded-for': randomIp(), ...options.headers });
  if (options.body !== undefined) headers.set('content-type', 'application/json');
  if (options.jar?.size) headers.set('cookie', options.jar.header());
  const response = await auth().handler(
    new Request(new URL(path, BASE_URL), {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      redirect: 'manual',
    }),
  );
  options.jar?.store(response);
  return response;
}

export const linkFrom = (message: EmailMessage | undefined): string => {
  const match = message?.text.match(/https?:\/\/\S+/);
  if (!match) throw new Error('No link in email');
  return match[0];
};
