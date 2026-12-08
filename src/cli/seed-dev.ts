import { hashPassword } from 'better-auth/crypto';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { findOrCreateUser } from '@/modules/identity';
import { uuidv7 } from '@/shared/ids';

/**
 * Local test accounts (development only). Every password equals the account's email address, so the accounts are
 * obviously not for real use. Idempotent: run again to reset the passwords and memberships.
 *
 *   pnpm db:seed
 */
const ORGANIZATIONS = [
  {
    slug: 'test-kapadokya-balon',
    name: 'Kapadokya Balon (Test)',
    legalName: 'Kapadokya Balon Turizm Ltd. (Test)',
    kind: 'PROVIDER' as const,
    members: [
      { email: 'organizasyon@aktiverno.test', name: 'Osman Organizasyon', role: 'owner' },
      { email: 'personel@aktiverno.test', name: 'Pelin Personel', role: 'reservationStaff' },
    ],
  },
  {
    slug: 'test-ege-atv',
    name: 'Ege ATV Safari (Test)',
    legalName: 'Ege ATV Turizm Ltd. (Test)',
    kind: 'PROVIDER' as const,
    members: [{ email: 'atv@aktiverno.test', name: 'Ahmet ATV', role: 'owner' }],
  },
  {
    slug: 'test-gokhan-turizm',
    name: 'Gökhan Turizm (Test)',
    legalName: 'Gökhan Turizm Seyahat A.Ş. (Test)',
    kind: 'AGENCY' as const,
    members: [{ email: 'acente@aktiverno.test', name: 'Gökhan Acente', role: 'owner' }],
  },
];
const ADMIN = { email: 'admin@aktiverno.test', name: 'Aktiverno Admin' };

async function userWithPassword(tx: TransactionClient, person: { email: string; name: string }) {
  const { userId } = await findOrCreateUser(tx, person);
  const password = await hashPassword(person.email);
  const account = await tx.account.findFirst({ where: { userId, providerId: 'credential' }, select: { id: true } });
  if (account) await tx.account.update({ where: { id: account.id }, data: { password } });
  else
    await tx.account.create({ data: { id: uuidv7(), userId, accountId: userId, providerId: 'credential', password } });
  return userId;
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('db:seed creates accounts with known passwords and never runs in production.');
    process.exitCode = 1;
    return;
  }
  await inTransaction(async (tx) => {
    const adminId = await userWithPassword(tx, ADMIN);
    await tx.user.update({ where: { id: adminId }, data: { isPlatformAdmin: true } });
    for (const org of ORGANIZATIONS) {
      let organization = await tx.organization.findUnique({ where: { slug: org.slug } });
      if (!organization) {
        organization = await tx.organization.create({ data: { id: uuidv7(), name: org.name, slug: org.slug } });
        await tx.organizationProfile.create({
          data: { organizationId: organization.id, kind: org.kind, legalName: org.legalName },
        });
      }
      for (const member of org.members) {
        const userId = await userWithPassword(tx, member);
        const existing = await tx.member.findFirst({ where: { organizationId: organization.id, userId } });
        if (existing) await tx.member.update({ where: { id: existing.id }, data: { role: member.role } });
        else
          await tx.member.create({
            data: { id: uuidv7(), organizationId: organization.id, userId, role: member.role },
          });
      }
    }
  });
  console.log('Test accounts (password = email address):');
  console.log(`  ${ADMIN.email}  — Aktiverno super admin (/admin)`);
  for (const org of ORGANIZATIONS)
    for (const m of org.members)
      console.log(`  ${m.email}  — ${org.name}, ${org.kind === 'AGENCY' ? 'acente' : 'organizasyon'}, ${m.role}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void db().$disconnect());
