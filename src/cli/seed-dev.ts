import { hashPassword } from 'better-auth/crypto';
import { db, inTransaction, type TransactionClient } from '@/infrastructure/database/client';
import { createActivity, replacePrices } from '@/modules/catalog';
import { findOrCreateUser, type AuthenticatedContext } from '@/modules/identity';
import {
  changeActivityStatus,
  createPool,
  createSchedule,
  editActivity,
  replaceRequirements,
} from '@/modules/reservations';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';

/**
 * Local test accounts (development only). Every password equals the account's email address, so the accounts are
 * obviously not for real use. Idempotent: run again to reset the passwords and memberships. Providers without
 * activities also get a sample activity on sale (balloon sessions, ATV rental) to try agency bookings with.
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

/** Sample activities on sale (only created once per organization): a balloon with daily times and an ATV rental. */
async function seedSamples() {
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const everyDay = [1, 2, 3, 4, 5, 6, 7];
  const balloonOrg = await db().organization.findUniqueOrThrow({ where: { slug: 'test-kapadokya-balon' } });
  if ((await db().activity.count({ where: { organizationId: balloonOrg.id } })) === 0) {
    const ctx = await ownerContext('organizasyon@aktiverno.test', balloonOrg.id);
    const { id } = await createActivity(ctx, {
      type: 'Balon',
      name: 'Sıcak Hava Balonu',
      bookingMode: 'SESSION',
      bookingUnit: 'PARTICIPANT',
    });
    await editActivity(ctx, id, {
      description: 'Gün doğumunda Kapadokya üzerinde yaklaşık 1 saatlik uçuş.',
      durationMinutes: 60,
      sessionCapacity: 20,
      maxParticipantsPerBooking: 20,
      meetingPoint: 'Göreme kalkış alanı',
    });
    await replacePrices(ctx, id, {
      prices: [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 450_000 }],
    });
    await changeActivityStatus(ctx, id, 'ACTIVE');
    await createSchedule(ctx, id, { validFrom: today, weekdays: everyDay, startTimes: ['06:00', '07:00'] });
  }
  const atvOrg = await db().organization.findUniqueOrThrow({ where: { slug: 'test-ege-atv' } });
  if ((await db().activity.count({ where: { organizationId: atvOrg.id } })) === 0) {
    const ctx = await ownerContext('atv@aktiverno.test', atvOrg.id);
    const pool = await createPool(ctx, { name: 'ATV filosu', kind: 'ATV', quantity: 8, tracksUnits: false });
    const { id } = await createActivity(ctx, {
      type: 'ATV',
      name: 'ATV Safari',
      bookingMode: 'RENTAL',
      bookingUnit: 'RESOURCE',
    });
    await editActivity(ctx, id, {
      description: 'Rehberli orman parkuru. Fiyat ATV başına.',
      rentalMinMinutes: 60,
      rentalMaxMinutes: 240,
      rentalStepMinutes: 30,
      bufferMinutes: 15,
      openingHours: everyDay.map((weekday) => ({ weekday, open: '09:00', close: '19:00' })),
    });
    await replaceRequirements(ctx, id, { requirements: [{ poolId: pool.id, mode: 'PER_UNIT', quantity: 1 }] });
    await replacePrices(ctx, id, {
      prices: [{ categoryCode: null, validFrom: null, validTo: null, amountMinor: 120_000 }],
    });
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
