import { z } from 'zod';
import { db } from '@/infrastructure/database/client';
import { AppError } from '@/shared/errors';
import { uuidv7 } from '@/shared/ids';
import type { AuthenticatedContext } from './current-user';

/**
 * Phones that receive push notifications (ADR-0017, SPR-015-T006). A device belongs to the session that registered it,
 * so it disappears with that session (sign-out, revocation, blocked account). Re-registering the same app install
 * moves its token to the current user and session.
 */
export const registerPushDeviceSchema = z
  .object({
    token: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$/, 'An Expo push token is required.'),
    platform: z.enum(['ios', 'android']),
  })
  .strict();
export type RegisterPushDeviceInput = z.infer<typeof registerPushDeviceSchema>;

const sessionOf = (ctx: AuthenticatedContext) => {
  if (!ctx.sessionId) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return ctx.sessionId;
};

export async function registerPushDevice(ctx: AuthenticatedContext, input: RegisterPushDeviceInput): Promise<void> {
  const sessionId = sessionOf(ctx);
  const data = { userId: ctx.user.id, sessionId, platform: input.platform };
  await db().pushDevice.upsert({
    where: { token: input.token },
    create: { id: uuidv7(), token: input.token, ...data },
    update: data,
  });
}

/** Stop push to the phone of the current session (the app calls this before signing out). */
export async function unregisterPushDevices(ctx: AuthenticatedContext): Promise<void> {
  await db().pushDevice.deleteMany({ where: { sessionId: sessionOf(ctx), userId: ctx.user.id } });
}

/** Push tokens of these users' live sessions (not expired, account not blocked). */
export async function pushTokensOf(userIds: readonly string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = await db().pushDevice.findMany({
    where: {
      userId: { in: [...userIds] },
      session: { expiresAt: { gt: new Date() } },
      user: { disabledAt: null },
    },
    select: { token: true },
  });
  return rows.map((r) => r.token);
}

/** Forget tokens Expo reports as no longer registered (the app was removed or push was turned off). */
export async function forgetPushTokens(tokens: readonly string[]): Promise<void> {
  if (tokens.length > 0) await db().pushDevice.deleteMany({ where: { token: { in: [...tokens] } } });
}
