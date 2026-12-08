import { parseArgs } from 'node:util';
import { z } from 'zod';
import { db, inTransaction } from '@/infrastructure/database/client';
import { findOrCreateUser, hasPassword, issueSetPasswordLink } from '@/modules/identity';

/**
 * Bootstrap an Aktiverno platform administrator (ADR-0012). There is no sign-up and no UI to grant this flag:
 * whoever can run commands on the server decides. Creates the account if needed, sets the flag and prints a
 * set-password link while the account has no password.
 *
 *   pnpm admin:create --email admin@example.com --name "Ad Soyad"
 *   node create-platform-admin.mjs --email … --name …          (inside the production image)
 */
const input = z.object({ email: z.email().max(254), name: z.string().trim().min(1).max(120) });

async function main() {
  const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
  const parsed = input.safeParse(values);
  if (!parsed.success) {
    console.error('Usage: pnpm admin:create --email <email> --name "<full name>"');
    process.exitCode = 2;
    return;
  }
  const { userId, created } = await inTransaction(async (tx) => {
    const user = await findOrCreateUser(tx, parsed.data);
    await tx.user.update({ where: { id: user.userId }, data: { isPlatformAdmin: true } });
    return user;
  });
  console.log(created ? 'Platform admin created.' : 'Existing user is now a platform admin.');
  if (await hasPassword(userId)) {
    console.log('The account already has a password; sign in with it.');
  } else {
    const link = await issueSetPasswordLink(userId);
    console.log(`Set-password link (valid until ${link.expiresAt}):\n${link.url}`);
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void db().$disconnect());
