import { createHash } from 'node:crypto';
import { appOrigins, nativeAppOrigins } from './origins';
import { expo } from '@better-auth/expo';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { nextCookies } from 'better-auth/next-js';
import { organization } from 'better-auth/plugins';
import { createAccessControl } from 'better-auth/plugins/access';
import type { PrismaClient } from '@/generated/prisma/client';
import { serverEnv } from '@/config/env';
import { createRateLimitStore, type RateLimitRule, type RateLimitStore } from '@/infrastructure/cache/rate-limit-store';
import { createRedisCounter, type RedisCounter } from '@/infrastructure/cache/redis';
import { db } from '@/infrastructure/database/client';
import { passwordResetEmail, verificationEmail } from '@/infrastructure/email/auth-emails';
import { mailer, type EmailMessage, type Mailer } from '@/infrastructure/email/mailer';
import { logger } from '@/infrastructure/logging/logger';
import {
  ROLES,
  rolePermissions,
  statements,
  type Permission,
  type Role,
} from '@/modules/organizations/contracts/permissions';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/shared/password-policy';
import { uuidv7 } from '@/shared/ids';

/**
 * Better Auth configuration (ADR-0008, docs/SECURITY.md §1).
 * - Email + password, no public sign-up (ADR-0012): accounts are created by the platform admin or an organization owner
 *   (identity `findOrCreateUser`, verified) and get their password through a set-password link (a reset token).
 * - Sessions in HTTP-only cookies (Secure in production), 7 days, refreshed daily.
 * - Password reset links expire after 1 hour and revoke all existing sessions.
 * - IDs are UUIDv7 (TD-011). Telemetry is disabled. Origin/CSRF checks are always on.
 * - Rate limits per client IP and per email address (SPR-002-T004), stored in Redis with an in-process fallback.
 * - Organization plugin (ADR-0008): organizations, members, invitations and the session's active organization, with the
 *   predefined roles registered from the organizations module. Its HTTP endpoints are closed: organization changes go
 *   through `/api/v1` use cases (validation, profile, audit); the server calls the plugin API directly.
 */
export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/shared/password-policy';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

/** Better Auth access control built from the code-defined permissions (single definition, ADR-0008). */
const accessControl = createAccessControl(statements);
const toStatements = (permissions: readonly Permission[]) => {
  const grouped: Record<string, string[]> = {};
  for (const permission of permissions) {
    const [resource = '', action = ''] = permission.split(':');
    (grouped[resource] ??= []).push(action);
  }
  return grouped as Parameters<typeof accessControl.newRole>[0];
};
const accessRoles = Object.fromEntries(
  ROLES.map((role) => [role, accessControl.newRole(toStatements(rolePermissions[role]))]),
) as Record<Role, ReturnType<typeof accessControl.newRole>>;

/** Plugin endpoints reachable over HTTP. Everything else under /organization is served by /api/v1 use cases. */
const OPEN_ORGANIZATION_PATHS = new Set<string>();

/** Per-IP limits by auth endpoint (window in seconds). Other auth endpoints: 100 requests / 60 s. */
export const IP_RATE_LIMITS: Record<string, RateLimitRule> = {
  '/sign-in/email': { window: 60, max: 10 },
  '/request-password-reset': { window: 15 * 60, max: 5 },
  '/send-verification-email': { window: 15 * 60, max: 5 },
  '/reset-password': { window: 15 * 60, max: 10 },
};

/** Per-email limits (any IP): stops distributed guessing against one account and email flooding. */
export const EMAIL_RATE_LIMITS: Record<string, RateLimitRule> = {
  '/sign-in/email': { window: 15 * 60, max: 10 },
  '/request-password-reset': { window: 15 * 60, max: 3 },
  '/send-verification-email': { window: 15 * 60, max: 3 },
};

/** Email addresses are hashed in limiter keys so Redis holds no personal data. */
const emailKey = (path: string, email: string) =>
  `email:${path}:${createHash('sha256').update(email.trim().toLowerCase()).digest('hex')}`;

export type AuthDependencies = {
  prisma: PrismaClient;
  secret: string;
  baseURL: string;
  /** Resolved lazily so tests can swap the mailer after the auth instance exists. */
  getMailer: () => Mailer;
  production: boolean;
  rateLimit: RateLimitStore;
};

export function createAuth(deps: AuthDependencies) {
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
    // Web origins plus the mobile app (ADR-0017); the Expo plugin turns the app's `expo-origin` header into `Origin`.
    trustedOrigins: [...appOrigins(deps.baseURL, deps.production), ...nativeAppOrigins(deps.production)],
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
        // Set by the platform administration (SPR-011); never accepted from clients.
        disabledAt: { type: 'date', required: false, input: false },
      },
    },
    session: {
      expiresIn: SESSION_TTL_SECONDS,
      updateAge: 60 * 60 * 24,
    },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        sendInBackground('password-reset', passwordResetEmail(user.email, user.name, url));
      },
    },
    emailVerification: {
      sendOnSignUp: false,
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        sendInBackground('email-verification', verificationEmail(user.email, user.name, url));
      },
    },
    rateLimit: {
      enabled: true, // Better Auth enables it only in production by default
      window: 60,
      max: 100,
      customRules: IP_RATE_LIMITS,
      customStorage: { consume: (key, rule) => deps.rateLimit.consume(`ip:${key}`, rule) },
    },
    databaseHooks: {
      session: {
        create: {
          // Blocked accounts cannot open sessions (sign-in, reset-password auto sign-in, verification auto sign-in).
          before: async (session) => {
            const user = await deps.prisma.user.findUnique({
              where: { id: session.userId },
              select: { disabledAt: true },
            });
            if (user?.disabledAt) {
              throw new APIError('FORBIDDEN', { message: 'This account is disabled.', code: 'ACCOUNT_DISABLED' });
            }
          },
          // Remembered after the session exists: signing out later (sessions deleted) must not erase recent activity.
          after: async (session) => {
            await deps.prisma.user.update({ where: { id: session.userId }, data: { lastSignInAt: new Date() } });
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Server-side `auth.api.*` calls have no request; only HTTP access to plugin endpoints is closed.
        if (ctx.path.startsWith('/organization') && ctx.request && !OPEN_ORGANIZATION_PATHS.has(ctx.path)) {
          throw new APIError('NOT_FOUND');
        }
        // A user may rename themselves; names are shown to other organizations and in e-mails, so they stay as short
        // as the names staff enter for them (120), and the unused avatar URL stays a URL-sized string.
        if (ctx.path === '/update-user') {
          const { name, image } = (ctx.body ?? {}) as { name?: unknown; image?: unknown };
          if (
            (typeof name === 'string' && (name.trim().length === 0 || name.length > 120)) ||
            (typeof image === 'string' && image.length > 2048)
          ) {
            throw new APIError('BAD_REQUEST', { message: 'Invalid profile.', code: 'VALIDATION_FAILED' });
          }
        }
        const rule = EMAIL_RATE_LIMITS[ctx.path];
        const email: unknown = ctx.body?.email;
        if (!rule || typeof email !== 'string' || !email) return;
        const decision = await deps.rateLimit.consume(emailKey(ctx.path, email), rule);
        if (!decision.allowed) {
          throw new APIError(
            'TOO_MANY_REQUESTS',
            { message: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
            { 'X-Retry-After': String(decision.retryAfter ?? rule.window) },
          );
        }
      }),
    },
    // Must stay last: lets Server Actions set auth cookies.
    plugins: [
      organization({
        ac: accessControl,
        roles: accessRoles,
        creatorRole: 'owner',
        allowUserToCreateOrganization: false, // created by the organizations module (profile + audit in one transaction)
        invitationExpiresIn: 60 * 60 * 24 * 7, // FR-ORG-04: 7 days
      }),
      expo(), // mobile app sign-in (ADR-0017): native requests send `expo-origin` instead of a browser `Origin`
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let instance: Auth | undefined;
let redisCounter: RedisCounter | undefined;

/** Process-wide Better Auth instance, created on first use (no env access at build time). */
export function auth(): Auth {
  if (!instance) {
    const env = serverEnv();
    let lastFallbackLog = 0;
    instance = createAuth({
      prisma: db(),
      secret: env.BETTER_AUTH_SECRET,
      baseURL: env.BETTER_AUTH_URL,
      getMailer: mailer,
      production: env.NODE_ENV === 'production',
      rateLimit: createRateLimitStore({
        keyPrefix: `akt:${env.NODE_ENV}:auth:rl:`,
        primary: (redisCounter = env.REDIS_URL ? createRedisCounter(env.REDIS_URL) : undefined)?.counter,
        onPrimaryError: (error) => {
          if (Date.now() - lastFallbackLog < 30_000) return; // throttled while Redis is down
          lastFallbackLog = Date.now();
          logger.warn({ event: 'ratelimit.fallback', err: error }, 'Redis unavailable; using in-process rate limits');
        },
      }),
    });
  }
  return instance;
}

/** Test helper: drop the cached instance and close its Redis connection. */
export async function resetAuthForTests(): Promise<void> {
  instance = undefined;
  const counter = redisCounter;
  redisCounter = undefined;
  await counter?.close();
}
