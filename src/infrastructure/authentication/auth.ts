import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import type { PrismaClient } from '@/generated/prisma/client';
import { serverEnv } from '@/config/env';
import { db } from '@/infrastructure/database/client';
import { passwordResetEmail, verificationEmail } from '@/infrastructure/email/auth-emails';
import { mailer, type EmailMessage, type Mailer } from '@/infrastructure/email/mailer';
import { logger } from '@/infrastructure/logging/logger';
import { resolveLocale } from '@/shared/request-context';
import { uuidv7 } from '@/shared/ids';

/**
 * Better Auth configuration (ADR-0008, docs/SECURITY.md §1).
 * - Email + password; email verification is required before sign-in.
 * - Sessions in HTTP-only cookies (Secure in production), 7 days, refreshed daily.
 * - Password reset links expire after 1 hour and revoke all existing sessions.
 * - IDs are UUIDv7 (TD-011). Telemetry is disabled. Origin/CSRF checks are always on.
 * Organizations, roles and permissions are added in Sprint 3; rate limiting in SPR-002-T004.
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export type AuthDependencies = {
  prisma: PrismaClient;
  secret: string;
  baseURL: string;
  /** Resolved lazily so tests can swap the mailer after the auth instance exists. */
  getMailer: () => Mailer;
  production: boolean;
};

export function createAuth(deps: AuthDependencies) {
  const localeOf = (request?: Request) => resolveLocale(request?.headers.get('accept-language'));
  // Not awaited: response time must not reveal whether an account exists, and an SMTP outage must not
  // break sign-up (the user can request a new link). Failures are logged without the recipient address.
  const sendInBackground = (kind: string, message: EmailMessage) => {
    void deps
      .getMailer()
      .send(message)
      .catch((error: unknown) => logger.error({ event: 'email.failed', kind, err: error }, 'email delivery failed'));
  };

  return betterAuth({
    appName: 'Aktiverno',
    secret: deps.secret,
    baseURL: deps.baseURL,
    trustedOrigins: [deps.baseURL],
    database: prismaAdapter(deps.prisma, { provider: 'postgresql' }),
    telemetry: { enabled: false },
    advanced: {
      // Better Auth disables origin/CSRF checks when NODE_ENV=test; keep them on everywhere so tests
      // exercise production behavior and a mis-set NODE_ENV cannot remove CSRF protection.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      cookiePrefix: 'aktiverno',
      useSecureCookies: deps.production,
      database: { generateId: () => uuidv7() },
    },
    user: {
      additionalFields: {
        // Never accepted from clients; granted only by an operator-level process.
        isPlatformAdmin: { type: 'boolean', required: false, defaultValue: false, input: false },
      },
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: 60 * 60 * 24,
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }, request) => {
        sendInBackground('password-reset', passwordResetEmail(localeOf(request), user.email, user.name, url));
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }, request) => {
        sendInBackground('email-verification', verificationEmail(localeOf(request), user.email, user.name, url));
      },
    },
    // Must stay last: lets Server Actions set auth cookies.
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;

/** Process-wide Better Auth instance, created on first use (no env access at build time). */
export function auth(): Auth {
  if (!instance) {
    const env = serverEnv();
    instance = createAuth({
      prisma: db(),
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      getMailer: mailer,
      production: env.NODE_ENV === 'production',
    });
  }
  return instance;
}

/** Test helper: drop the cached instance (e.g. after changing env stubs). */
export function resetAuthForTests(): void {
  instance = undefined;
}
