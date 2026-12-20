import { db } from '@/infrastructure/database/client';
import { createActivity, setAgencyPrice } from '@/modules/catalog';
import type { AuthenticatedContext } from '@/modules/identity';
import {
  addDays,
  approveBookingChange,
  cancelBooking,
  changeActivityStatus,
  confirmBooking,
  createAgencyBooking,
  createDirectBooking,
  createPool,
  createUnavailability,
  createUnit,
  editActivity,
  expireHeldBookings,
  markBookingOutcome,
  modifyBooking,
  rejectBooking,
  rejectBookingChange,
  setActivityPool,
  slotAvailability,
  updateUnit,
  type BookingView,
} from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { uuidv7 } from '@/shared/ids';

/**
 * Sample data for looking at every screen state (development only; owner request 2026-12-13). Uses the accounts and
 * organizations of `pnpm db:seed` and adds no users. Everything goes through the normal use cases, so capacity, prices,
 * history and notifications follow the business rules:
 * - catalogue: activities on sale, a draft with missing setup, an archived one; a pool tracked unit by unit (one unit
 *   retired); unavailability windows;
 * - bookings over the last 30 days and the next 14: confirmed, completed, no-show, cancelled by either side, agency
 *   requests waiting, confirmed, rejected or expired, change requests waiting, approved or rejected, edited bookings.
 * Past bookings are made in the future and then moved back (a booking cannot be made for a past start).
 * Runs once; it stops when the samples are already there.
 *
 *   pnpm db:seed && pnpm db:seed:demo
 */

const GUESTS = [
  'Ayşe Yılmaz',
  'Mehmet Kaya',
  'Elif Demir',
  'Mustafa Çelik',
  'Zeynep Şahin',
  'Ahmet Öztürk',
  'Fatma Arslan',
  'Emre Doğan',
  'Selin Aydın',
  'Burak Koç',
  'Deniz Kurt',
  'Ece Polat',
  'Can Özdemir',
  'Merve Aksoy',
  'Oğuz Yıldız',
  'Hande Erdoğan',
  'Kerem Güneş',
  'Ceren Tekin',
  'John Smith',
  'Anna Müller',
  'Hiroshi Tanaka',
  'Maria Rossi',
  'Olga Ivanova',
  'Pierre Dubois',
  'Sofia García',
  'Lars Jensen',
];
const NOTES = ['Çocuklu aile', 'Vejetaryen kahvaltı', 'Doğum günü sürprizi', null, null, 'İngilizce rehber istiyor'];

let seq = 0;
const pick = <T>(list: readonly T[]) => list[seq++ % list.length]!;
const phone = () =>
  `+90 5${30 + (seq % 60)} ${String(100 + ((seq * 37) % 900))} ${String(10 + (seq % 89))} ${String(10 + ((seq * 7) % 89))}`;
const PLACES = ['Kaya Otel, Göreme', 'Marina kapısı', 'Lara Beach Otel lobisi', 'Havalimanı dış hatlar'];
const transfer = () =>
  seq % 3 === 0 ? { hasTransfer: true, pickupPlace: pick(PLACES) } : { hasTransfer: false, pickupPlace: null };
const guest = () => ({
  ...transfer(),
  leadGuestName: pick(GUESTS),
  leadGuestPhone: phone(),
  notes: pick(NOTES),
});

const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
const day = (offset: number) => addDays(today, offset);

const stats = { created: 0, skipped: 0 };
const skip = (what: string, error: unknown) => {
  stats.skipped += 1;
  const reason = (error as { extensions?: { reason?: string } })?.extensions?.reason ?? (error as Error).message;
  console.warn(`  atlandı: ${what} (${reason})`);
};

async function contextOf(email: string, slug: string): Promise<AuthenticatedContext> {
  const user = await db().user.findUnique({ where: { email } });
  const org = await db().organization.findUnique({ where: { slug } });
  if (!user || !org) throw new Error(`Önce pnpm db:seed çalıştırın (${email} / ${slug} yok).`);
  return {
    requestId: `seed-demo-${uuidv7()}`,
    locale: 'tr',
    user: { id: user.id, name: user.name, email: user.email, emailVerified: true, isPlatformAdmin: false },
    sessionActiveOrganizationId: org.id,
    headers: new Headers(),
  };
}

/** Moves a booking (and the places it holds) `days` days back, keeping the time of day. */
async function moveBack(bookingId: string, days: number) {
  const ms = days * 24 * 60 * 60 * 1000;
  await db().$transaction(async (tx) => {
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
    await tx.booking.update({
      where: { id: bookingId },
      data: { startsAt: new Date(b.startsAt.getTime() - ms), endsAt: new Date(b.endsAt.getTime() - ms) },
    });
    for (const a of await tx.resourceAllocation.findMany({ where: { bookingId } }))
      await tx.resourceAllocation.update({
        where: { id: a.id },
        data: { startsAt: new Date(a.startsAt.getTime() - ms), endsAt: new Date(a.endsAt.getTime() - ms) },
      });
  });
}

type Provider = { ctx: AuthenticatedContext; staff?: AuthenticatedContext; id: string; unitPrice: number };

/** A bookable start on `date` with room for `units`, rotating through the day so bookings spread out. */
async function slotFor(p: Provider, activityId: string, date: string, units: number, except?: string) {
  const slots = (await slotAvailability(p.ctx, activityId, { date })).filter(
    (s) => s.bookable && s.remaining >= units && s.start !== except,
  );
  return slots.length ? slots[seq++ % slots.length]! : null;
}

async function direct(p: Provider, activityId: string, date: string, units: number, by = p.ctx) {
  const slot = await slotFor(p, activityId, date, units);
  if (!slot) throw new Error(`no free start on ${date}`);
  const { booking } = await createDirectBooking(by, {
    activityId,
    start: slot.start,
    end: slot.end,
    units,
    // Two riders per vehicle, sometimes one fewer (the ATV rule; other activities accept any count).
    participants: units * 2 - (seq % 2),
    unitPriceMinor: p.unitPrice,
    ...guest(),
  });
  stats.created += 1;
  return booking;
}

async function request(p: Provider, agency: AuthenticatedContext, activityId: string, date: string, units: number) {
  const slot = await slotFor(p, activityId, date, units);
  if (!slot) throw new Error(`no free start on ${date}`);
  const { booking } = await createAgencyBooking(agency, p.id, {
    activityId,
    start: slot.start,
    end: slot.end,
    units,
    participants: units * 2,
    ...guest(),
  });
  stats.created += 1;
  return booking;
}

const confirm = (p: Provider, b: BookingView) => confirmBooking(p.ctx, b.id, { unitPriceMinor: p.unitPrice });

/** An agency asks to move a confirmed booking to another start the same day. */
async function askChange(p: Provider, agency: AuthenticatedContext, b: BookingView) {
  const slot = await slotFor(p, b.activityId, b.start.slice(0, 10), b.units + 1, b.start);
  if (!slot) throw new Error('no other start for a change');
  return modifyBooking(agency, b.id, {
    start: slot.start,
    end: slot.end,
    units: b.units + 1,
    participants: (b.units + 1) * 2,
    expectedVersion: b.version,
  });
}

async function attempt<T>(what: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    skip(what, error);
    return null;
  }
}

/** Bookings over the last 30 days: made far ahead, moved back, then marked like a real day would end. */
async function past(p: Provider, agency: AuthenticatedContext, activityId: string, perDay: number, days = 30) {
  for (let back = 1; back <= days; back++) {
    for (let i = 0; i < perDay; i++) {
      await attempt(`geçmiş randevu -${back}g`, async () => {
        const fromAgency = (back + i) % 2 === 0;
        const units = 1 + ((back + i) % 3);
        // Made on the same weekday 7–8 weeks ahead, then moved back a whole number of weeks: the booking lands on its past
        // day at a start the activity offers on that weekday (a weekday it is closed gets no booking).
        let weeks = Math.ceil((45 + back) / 7);
        if (!(await slotFor(p, activityId, day(weeks * 7 - back), units))) weeks += 1;
        const ahead = weeks * 7 - back;
        let b = fromAgency
          ? await request(p, agency, activityId, day(ahead), units)
          : await direct(p, activityId, day(ahead), units);
        if (fromAgency) b = await confirm(p, b);
        const roll = (back * 7 + i * 3) % 20;
        if (roll === 0) await cancelBooking(fromAgency ? agency : p.ctx, b.id, 'Müşteri planını değiştirdi');
        await moveBack(b.id, ahead + back);
        if (roll === 0) return;
        if (roll <= 2) await markBookingOutcome(p.ctx, b.id, 'NO_SHOW');
        else if (roll <= 16) await markBookingOutcome(p.ctx, b.id, 'COMPLETED');
        // The rest stay confirmed: past bookings nobody closed yet.
      });
    }
  }
}

/** Today: one finished and closed, one started and waiting to be closed, the rest still ahead. */
async function todays(p: Provider, agency: AuthenticatedContext, activityId: string) {
  const done = await attempt('bugün (tamamlandı)', async () => {
    const b = await direct(p, activityId, day(46), 2);
    await moveBack(b.id, 46);
    return b;
  });
  const now = utcToWallTime(new Date(), TIME_ZONE);
  if (done && done.start.slice(11) < now.slice(11))
    await attempt('bugün tamamla', () => markBookingOutcome(p.ctx, done.id, 'COMPLETED'));
  await attempt('bugün (başladı)', async () => {
    const b = await request(p, agency, activityId, day(46), 1);
    await confirm(p, b);
    await moveBack(b.id, 46);
  });
  for (let i = 0; i < 2; i++)
    await attempt('bugün (ileride)', async () => {
      const b = await direct(p, activityId, day(47), 1 + i);
      await moveBack(b.id, 47);
    });
}

/** The next 14 days, with every request and change state. */
async function upcoming(p: Provider, agency: AuthenticatedContext, activityId: string, perDay: number) {
  for (let d = 1; d <= 14; d++)
    for (let i = 0; i < perDay; i++)
      await attempt(`gelecek randevu +${d}g`, () =>
        direct(p, activityId, day(d), 1 + ((d + i) % 3), i % 2 && p.staff ? p.staff : p.ctx),
      );

  const cases: [string, number, (b: BookingView) => Promise<unknown>][] = [
    ['talep bekliyor', 1, async () => undefined],
    ['talep bekliyor', 2, async () => undefined],
    ['talep bekliyor', 3, async () => undefined],
    ['talep onaylandı', 4, (b) => confirm(p, b)],
    ['talep onaylandı', 5, (b) => confirm(p, b)],
    ['değişiklik bekliyor', 6, async (b) => askChange(p, agency, await confirm(p, b))],
    ['değişiklik bekliyor', 7, async (b) => askChange(p, agency, await confirm(p, b))],
    [
      'değişiklik onaylandı',
      8,
      async (b) => {
        await askChange(p, agency, await confirm(p, b));
        await approveBookingChange(p.ctx, b.id);
      },
    ],
    [
      'değişiklik reddedildi',
      9,
      async (b) => {
        await askChange(p, agency, await confirm(p, b));
        await rejectBookingChange(p.ctx, b.id, 'O saatte araç kalmadı');
      },
    ],
    ['talep reddedildi', 10, (b) => rejectBooking(p.ctx, b.id, 'Hava koşulları uygun değil')],
    ['acente iptal etti', 11, (b) => cancelBooking(agency, b.id, 'Misafir tatilini iptal etti')],
    [
      'onaylı, sonra acente iptal etti',
      12,
      async (b) => {
        await confirm(p, b);
        await cancelBooking(agency, b.id, 'Grup küçüldü');
      },
    ],
    [
      'acente bilgileri düzenledi',
      13,
      (b) => modifyBooking(agency, b.id, { participants: b.participants - 1, notes: 'Bir kişi gelemiyor' }),
    ],
  ];
  for (const [what, d, then] of cases)
    await attempt(what, async () => then(await request(p, agency, activityId, day(d), 1 + (d % 2))));

  await attempt('organizasyon iptal etti', async () => {
    const b = await direct(p, activityId, day(9), 1);
    await cancelBooking(p.ctx, b.id, 'Parkur bakımda');
  });
  await attempt('personel düzenledi', async () => {
    const b = await direct(p, activityId, day(5), 2);
    await modifyBooking(p.ctx, b.id, {
      participants: 3,
      notes: 'Değişti: bir kişi daha geliyor',
      expectedVersion: b.version,
    });
  });
  await attempt('süresi dolan talep', async () => {
    const b = await request(p, agency, activityId, day(6), 1);
    await db().booking.update({ where: { id: b.id }, data: { holdExpiresAt: new Date(Date.now() - 60_000) } });
    await expireHeldBookings();
  });
}

async function activity(
  ctx: AuthenticatedContext,
  input: { type: string; name: string },
  details: Parameters<typeof editActivity>[2],
  poolId: string | null,
  status: 'ACTIVE' | 'DRAFT' | 'ARCHIVED',
) {
  const { id } = await createActivity(ctx, input);
  await editActivity(ctx, id, details);
  if (poolId) await setActivityPool(ctx, id, { poolId });
  if (status !== 'DRAFT') await changeActivityStatus(ctx, id, status);
  return id;
}

const hours = (days: number[], open: string, close: string) => days.map((weekday) => ({ weekday, open, close }));

/**
 * The provider's main activity on sale and its pool, whatever they are called now (the owner's database may have
 * renamed or replaced the `pnpm db:seed` samples). Without one on sale with at least 4 places, a sample one is made.
 */
async function onSale(
  ctx: AuthenticatedContext,
  organizationId: string,
  fallback: {
    pool: { name: string; kind: string; quantity: number };
    activity: { type: string; name: string };
    details: Parameters<typeof editActivity>[2];
  },
): Promise<{ activityId: string; poolId: string }> {
  const links = await db().activityPool.findMany({
    where: { organizationId, pool: { archivedAt: null, tracksUnits: false, quantity: { gte: 4 } } },
    orderBy: { pool: { quantity: 'desc' } },
  });
  for (const link of links) {
    const found = await db().activity.findFirst({ where: { id: link.activityId, organizationId, status: 'ACTIVE' } });
    if (found) return { activityId: found.id, poolId: link.poolId };
  }
  const pool = await createPool(ctx, { ...fallback.pool, tracksUnits: false });
  const activityId = await activity(ctx, fallback.activity, fallback.details, pool.id, 'ACTIVE');
  return { activityId, poolId: pool.id };
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    console.error('db:seed:demo is for development databases only.');
    process.exitCode = 1;
    return;
  }
  const atvCtx = await contextOf('atv@aktiverno.test', 'test-ege-atv');
  const balloonCtx = await contextOf('organizasyon@aktiverno.test', 'test-kapadokya-balon');
  const balloonStaff = await contextOf('personel@aktiverno.test', 'test-kapadokya-balon');
  const agency = await contextOf('acente@aktiverno.test', 'test-gokhan-turizm');
  const orgs = Object.fromEntries(
    (
      await db().organization.findMany({
        where: { slug: { in: ['test-ege-atv', 'test-kapadokya-balon', 'test-gokhan-turizm'] } },
      })
    ).map((o) => [o.slug, o.id]),
  ) as Record<string, string>;
  const atvOrg = orgs['test-ege-atv']!;
  const balloonOrg = orgs['test-kapadokya-balon']!;
  if (await db().activity.findFirst({ where: { organizationId: atvOrg, name: 'ATV Gece Turu' } })) {
    console.log(
      'Örnek veriler zaten eklenmiş (Ege ATV Safari\'de "ATV Gece Turu" var). Yeniden eklemek için önce veritabanını sıfırlayın.',
    );
    return;
  }

  console.log('Şirket bilgileri…');
  const contacts: [string, { contactEmail: string; contactPhone: string }][] = [
    [atvOrg, { contactEmail: 'rezervasyon@egeatv.test', contactPhone: '+90 252 555 10 10' }],
    [balloonOrg, { contactEmail: 'ucus@kapadokyabalon.test', contactPhone: '+90 384 555 20 20' }],
    [orgs['test-gokhan-turizm']!, { contactEmail: 'satis@gokhanturizm.test', contactPhone: '+90 212 555 30 30' }],
  ];
  for (const [organizationId, data] of contacts)
    await db().organizationProfile.updateMany({ where: { organizationId, contactEmail: null }, data });

  console.log('Aktiviteler ve kaynaklar…');
  const every = [1, 2, 3, 4, 5, 6, 7];
  const atvMain = await onSale(atvCtx, atvOrg, {
    pool: { name: 'ATV filosu (örnek)', kind: 'ATV', quantity: 8 },
    activity: { type: 'ATV', name: 'ATV Safari (örnek)' },
    details: {
      description: 'Rehberli orman parkuru.',
      durationMinutes: 90,
      openingHours: hours(every, '09:00', '19:00'),
    },
  });
  const balloonMain = await onSale(balloonCtx, balloonOrg, {
    pool: { name: 'Balon sepeti (örnek)', kind: 'Balon', quantity: 4 },
    activity: { type: 'Balon', name: 'Sıcak Hava Balonu (örnek)' },
    details: { description: 'Gün doğumu uçuşu.', durationMinutes: 60, openingHours: hours(every, '05:00', '08:00') },
  });
  const atvPool = { id: atvMain.poolId };
  const balloonPool = { id: balloonMain.poolId };
  const atvSafari = { id: atvMain.activityId };
  const balloon = { id: balloonMain.activityId };

  const night = await activity(
    atvCtx,
    { type: 'ATV', name: 'ATV Gece Turu' },
    {
      description: 'Kafa lambalı gece parkuru, ateş başında çay molası.',
      durationMinutes: 60,
      openingHours: hours(every, '19:00', '22:00'),
    },
    atvPool.id,
    'ACTIVE',
  );
  const buggyPool = await createPool(atvCtx, { name: 'Buggy filosu', kind: 'Buggy', quantity: 0, tracksUnits: true });
  const units: { id: string }[] = [];
  for (const code of ['B-01', 'B-02', 'B-03', 'B-04', 'B-05'])
    units.push(
      await createUnit(atvCtx, buggyPool.id, { code, name: code === 'B-05' ? 'Yedek araç' : 'Çift kişilik buggy' }),
    );
  await updateUnit(atvCtx, units[4]!.id, { status: 'RETIRED' });
  const buggy = await activity(
    atvCtx,
    { type: 'Buggy', name: 'Buggy Macera' },
    {
      description: 'Çamurlu parkurda iki kişilik buggy turu. Pazar kapalı.',
      durationMinutes: 120,
      openingHours: hours([1, 2, 3, 4, 5, 6], '10:00', '18:00'),
    },
    buggyPool.id,
    'ACTIVE',
  );
  await attempt('taslak aktivite', () =>
    activity(
      atvCtx,
      { type: 'Jeep', name: 'Jeep Safari' },
      {
        description: 'Henüz araç havuzu seçilmedi.',
        durationMinutes: 180,
        openingHours: hours([6, 7], '09:00', '17:00'),
      },
      null,
      'DRAFT',
    ),
  );
  await attempt('taslak aktivite', () =>
    activity(
      balloonCtx,
      { type: 'Tur', name: 'Gün Batımı Turu' },
      { description: 'Çalışma saatleri ve havuz eksik.', durationMinutes: 90, openingHours: [] },
      null,
      'DRAFT',
    ),
  );
  await attempt('arşiv aktivite', () =>
    activity(
      balloonCtx,
      { type: 'Balon', name: 'Özel Balon Uçuşu' },
      { description: 'Sezon dışı.', durationMinutes: 75, openingHours: hours(every, '05:00', '07:30') },
      balloonPool.id,
      'ARCHIVED',
    ),
  );
  await attempt('kesinti', () =>
    createUnavailability(atvCtx, {
      poolId: atvPool.id,
      quantity: 2,
      startsAt: `${day(3)}T09:00`,
      endsAt: `${day(3)}T13:00`,
      reason: 'MAINTENANCE',
      note: 'Periyodik bakım',
    }),
  );
  await attempt('kesinti', () =>
    createUnavailability(atvCtx, {
      poolId: buggyPool.id,
      unitId: units[1]!.id,
      startsAt: `${day(1)}T08:00`,
      endsAt: `${day(2)}T20:00`,
      reason: 'BREAKDOWN',
      note: 'Fren arızası',
    }),
  );
  await attempt('kesinti', () =>
    createUnavailability(balloonCtx, {
      poolId: balloonPool.id,
      quantity: 1,
      startsAt: `${day(5)}T05:00`,
      endsAt: `${day(5)}T08:00`,
      reason: 'OTHER',
      note: 'Pilot izinli',
    }),
  );

  const atv: Provider = { ctx: atvCtx, id: atvOrg, unitPrice: 150_000 };
  const balloonP: Provider = { ctx: balloonCtx, staff: balloonStaff, id: balloonOrg, unitPrice: 900_000 };

  // Price definitions ("Fiyat Tanım", ADR-0018): pending requests of this agency show them when confirming.
  await attempt('fiyat tanımı', () =>
    setAgencyPrice(atvCtx, {
      agencyId: agency.sessionActiveOrganizationId!,
      activityId: atvSafari.id,
      unitPriceMinor: 140_000,
    }),
  );
  await attempt('fiyat tanımı', () =>
    setAgencyPrice(balloonCtx, {
      agencyId: agency.sessionActiveOrganizationId!,
      activityId: balloon.id,
      unitPriceMinor: 850_000,
    }),
  );

  console.log('Ege ATV Safari randevuları…');
  await past(atv, agency, atvSafari.id, 2);
  await todays(atv, agency, atvSafari.id);
  await upcoming(atv, agency, atvSafari.id, 2);
  for (let d = 1; d <= 7; d++) await attempt('buggy', () => direct(atv, buggy, day(d), 1 + (d % 2)));
  for (let d = 1; d <= 5; d++)
    await attempt('gece turu', () => request(atv, agency, night, day(d), 1).then((b) => confirm(atv, b)));
  await past(atv, agency, buggy, 1, 10);

  console.log('Kapadokya Balon randevuları…');
  await past(balloonP, agency, balloon.id, 1, 20);
  await todays(balloonP, agency, balloon.id);
  await upcoming(balloonP, agency, balloon.id, 1);

  console.log(`Tamam: ${stats.created} randevu oluşturuldu, ${stats.skipped} adım atlandı.`);
  console.log("Bildirim e-postaları outbox üzerinden Mailpit'e gider (pnpm worker çalışıyorsa).");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void db().$disconnect());
