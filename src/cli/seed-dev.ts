import { hashPassword } from 'better-auth/crypto';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { createActivity } from '@/modules/catalog';
import { findOrCreateUser, type AuthenticatedContext } from '@/modules/identity';
import { changeActivityStatus, createPool, editActivity, replaceRequirements } from '@/modules/reservations';
import { uuidv7 } from '@/shared/ids';

/**
 * Local test accounts (development only). Every password equals the account's email address, so the accounts are
 * obviously not for real use. Idempotent: run again to reset the passwords and memberships. Providers without
 * activities also get a sample activity on sale (balloon flights, ATV tours) to try agency bookings with.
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

/** Acts as an organization owner through the normal use cases, so samples obey every business rule. */
async function ownerContext(email: string, organizationId: string): Promise<AuthenticatedContext> {
  const user = await db().user.findUniqueOrThrow({ where: { email } });
  return {
    requestId: `seed-${uuidv7()}`,
    locale: 'tr',
    user: { id: user.id, name: user.name, email: user.email, emailVerified: true, isPlatformAdmin: false },
    sessionActiveOrganizationId: organizationId,
    headers: new Headers(),
  };
}

/** Sample activities on sale (only created once per organization): balloon flights and ATV tours (ADR-0015). */
async function seedSamples() {
  const everyDay = [1, 2, 3, 4, 5, 6, 7];
  const samples = [
    {
      slug: 'test-kapadokya-balon',
      email: 'organizasyon@aktiverno.test',
      pool: { name: 'Balon sepeti', kind: 'Balon', quantity: 4 },
      activity: { type: 'Balon', name: 'Sıcak Hava Balonu' },
      details: {
        description: 'Gün doğumunda Kapadokya üzerinde yaklaşık 1 saatlik uçuş.',
        durationMinutes: 60,
        openingHours: everyDay.map((weekday) => ({ weekday, open: '05:00', close: '08:00' })),
      },
    },
    {
      slug: 'test-ege-atv',
      email: 'atv@aktiverno.test',
      pool: { name: 'ATV filosu', kind: 'ATV', quantity: 8 },
      activity: { type: 'ATV', name: 'ATV Safari' },
      details: {
        description: "Rehberli orman parkuru. Bir ATV'ye en fazla iki kişi.",
        durationMinutes: 90,
        openingHours: everyDay.map((weekday) => ({ weekday, open: '09:00', close: '19:00' })),
      },
    },
  ];
  for (const sample of samples) {
    const org = await db().organization.findUniqueOrThrow({ where: { slug: sample.slug } });
    if ((await db().activity.count({ where: { organizationId: org.id } })) > 0) continue;
    const ctx = await ownerContext(sample.email, org.id);
    const pool = await createPool(ctx, { ...sample.pool, tracksUnits: false });
    const { id } = await createActivity(ctx, { ...sample.activity, bookingMode: 'RENTAL', bookingUnit: 'RESOURCE' });
    await editActivity(ctx, id, sample.details);
    await replaceRequirements(ctx, id, { requirements: [{ poolId: pool.id, mode: 'PER_UNIT', quantity: 1 }] });
    await changeActivityStatus(ctx, id, 'ACTIVE');
  }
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
  await seedSamples();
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
