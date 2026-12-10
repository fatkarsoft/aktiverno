import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POST as confirmBooking } from '@/app/api/v1/bookings/[id]/confirm/route';
import { POST as cancelBooking } from '@/app/api/v1/bookings/[id]/cancel/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postMember } from '@/app/api/v1/members/route';
import { GET as exportBookings } from '@/app/api/v1/reports/bookings/export/route';
import { GET as bookingReport } from '@/app/api/v1/reports/bookings/route';
import { GET as occupancyReport } from '@/app/api/v1/reports/occupancy/route';
import { db } from '@/infrastructure/database/client';
import type { AuthenticatedContext } from '@/modules/identity';
import { adminPlatformCounts } from '@/modules/organizations';
import { addDays, platformBookingVolume } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, platformAdmin, setPassword, signIn, verifiedUser } from './api-client';
import { restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';
import { activity, agencyBook, type Jar } from './fixtures';

/** SPR-012: booking/revenue report, occupancy, CSV export, permissions and isolation. */
describe('reports', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const org = async (kind: 'PROVIDER' | 'AGENCY', name: string) => {
    const user = await verifiedUser(undefined, `${name} Sahip`);
    const { organizationId } = await createOrganization(user, { kind, name: `${name} ${Math.random()}` });
    return { ...user, organizationId };
  };
  const today = utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const d1 = addDays(today, 1);
  const d2 = addDays(today, 2);

  /** Balloon: 8 baskets, 60 minutes from 09:00 every day; one basket per person below (1.000 TL each). */
  const balloon = (jar: Jar) => activity(jar, { name: 'Balon', units: 8 });
  const slot = (activityId: string, day: string, units: number, guest: string, people = units) => ({
    activityId,
    start: `${day}T09:00`,
    units,
    participants: people,
    leadGuestName: guest,
    leadGuestPhone: '+90 555 000 00 00',
  });
  const report = (jar: Jar, query: string) => call(bookingReport, jar, { query });

  it('sums revenue by activity day; groups by day, activity, party and staff; isolates tenants', async () => {
    const op = await org('PROVIDER', 'Rapor Balon');
    const agency = await org('AGENCY', 'Rapor Acente');
    const b = await balloon(op.jar);

    const direct = await ok(
      await call(postBooking, op.jar, {
        body: { ...slot(b.activityId, d1, 3, '=1+1 Ali', 5), unitPriceMinor: 100_000 },
      }),
      201,
    );
    const fromAgency = await ok(
      await agencyBook(agency.jar, op.organizationId, slot(b.activityId, d1, 2, 'Ayşe')),
      201,
    );
    await ok(await call(confirmBooking, op.jar, { id: fromAgency.id, body: { unitPriceMinor: 100_000 } }));
    const pending = await ok(await agencyBook(agency.jar, op.organizationId, slot(b.activityId, d2, 1, 'Can')), 201);
    const cancelled = await ok(
      await call(postBooking, op.jar, { body: { ...slot(b.activityId, d2, 4, 'Deniz'), unitPriceMinor: 100_000 } }),
      201,
    );
    await ok(await call(cancelBooking, op.jar, { id: cancelled.id, body: { reason: 'Hava' } }));
    // one completed booking on d2 (marked directly: the outcome API only allows it after the start)
    const done = await ok(
      await call(postBooking, op.jar, { body: { ...slot(b.activityId, d2, 2, 'Ece'), unitPriceMinor: 100_000 } }),
      201,
    );
    await db().booking.update({ where: { id: done.id }, data: { status: 'COMPLETED' } });

    const byDay = await ok(await report(op.jar, `from=${d1}&to=${d2}&groupBy=day`));
    expect(byDay).toMatchObject({ kind: 'PROVIDER', ownOnly: false, groupBy: 'day' });
    expect(byDay.rows.map((r: { key: string }) => r.key)).toEqual([d1, d2]);
    expect(byDay.rows[0]).toMatchObject({ confirmedCount: 2, confirmedMinor: 500_000, completedMinor: 0, people: 7 });
    expect(byDay.rows[1]).toMatchObject({
      confirmedCount: 0,
      completedCount: 1,
      completedMinor: 200_000,
      pendingCount: 1,
      cancelledCount: 1,
      people: 2,
    });
    expect(byDay.totals).toMatchObject({ confirmedMinor: 500_000, completedMinor: 200_000, people: 9 });

    const byParty = await ok(await report(op.jar, `from=${d1}&to=${d2}&groupBy=party`));
    expect(byParty.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: 'direct', confirmedMinor: 300_000, completedMinor: 200_000 }),
        expect.objectContaining({ key: agency.organizationId, label: expect.stringContaining('Rapor Acente') }),
      ]),
    );
    const byStaff = await ok(await report(op.jar, `from=${d1}&to=${d2}&groupBy=staff`));
    expect(byStaff.rows.map((r: { key: string }) => r.key).sort()).toEqual([op.id, 'agency'].sort());
    const byActivity = await ok(await report(op.jar, `from=${d1}&to=${d2}&groupBy=activity`));
    expect(byActivity.rows).toEqual([expect.objectContaining({ key: b.activityId, label: 'Balon' })]);
    const byMonth = await ok(await report(op.jar, `from=${d1}&to=${d2}&groupBy=month`));
    expect(byMonth.totals.confirmedMinor).toBe(500_000);

    // the agency sees its own bookings at this provider, grouped by provider
    const agencyView = await ok(await report(agency.jar, `from=${d1}&to=${d2}&groupBy=party`));
    expect(agencyView.rows).toEqual([
      expect.objectContaining({ key: op.organizationId, confirmedMinor: 200_000, pendingCount: 1 }),
    ]);
    // another provider sees nothing of this
    const other = await org('PROVIDER', 'Baska');
    expect((await ok(await report(other.jar, `from=${d1}&to=${d2}`))).totals.confirmedCount).toBe(0);

    // invalid periods
    expect((await report(op.jar, `from=${d2}&to=${d1}`)).status).toBe(422);
    expect((await report(op.jar, `from=${d1}&to=${addDays(d1, 366)}`)).status).toBe(422);
    expect((await report(op.jar, 'from=2026-02-30&to=2026-03-01')).status).toBe(422);
    expect((await report(op.jar, `from=${d1}&to=${d2}&groupBy=nope`)).status).toBe(422);

    // CSV: Excel-friendly, totals row, formula cells defused; the list export is audited
    const csv = await report(op.jar, `from=${d1}&to=${d2}&groupBy=day&format=csv`);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    // UTF-8 BOM (Excel) — `text()` drops it while decoding, so check the bytes
    expect([...new Uint8Array(await csv.clone().arrayBuffer()).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await csv.text();
    expect(text.startsWith('Gün;')).toBe(true);
    expect(text).toContain(`${d1};2;5000,00;0;0,00;5000,00;7;5;0;0;0`);
    expect(text).toContain('TOPLAM;');
    const list = await call(exportBookings, op.jar, { query: `from=${d1}&to=${d2}` });
    const listText = await list.text();
    expect(listText.split('\r\n').filter(Boolean)).toHaveLength(1 + 5);
    expect(listText).toContain(
      `${direct.number};${d1};${d1} 09:00;${d1} 10:00;Balon;Doğrudan (kendi girişleriniz);'=1+1 Ali;5;3;3000,00;Onaylı;`,
    );
    expect(listText).toContain(';Acente talepleri;'); // agency staff names are not shown to the provider
    expect(listText).toContain(`\n${pending.number};`);
    expect(
      await db().auditLog.count({ where: { organizationId: op.organizationId, action: 'report.bookings_exported' } }),
    ).toBe(1);
  });

  it('limits sales staff to their own entries and keeps occupancy for report readers of providers', async () => {
    const op = await org('PROVIDER', 'Personel Org');
    const b = await balloon(op.jar);
    const email = uniqueEmail();
    const added = await ok(
      await call(postMember, op.jar, { body: { name: 'Satış Personeli', email, role: 'salesStaff' } }),
      201,
    );
    await setPassword(added.setPasswordLink.url);
    const staff = await signIn(email);
    await ok(
      await call(postBooking, staff, { body: { ...slot(b.activityId, d1, 2, 'Fatma', 3), unitPriceMinor: 100_000 } }),
      201,
    );
    await ok(
      await call(postBooking, op.jar, { body: { ...slot(b.activityId, d1, 6, 'Gül'), unitPriceMinor: 100_000 } }),
      201,
    );

    const own = await ok(await report(staff, `from=${d1}&to=${d1}`));
    expect(own).toMatchObject({ ownOnly: true, totals: { confirmedCount: 1, confirmedMinor: 200_000 } });
    const all = await ok(await report(op.jar, `from=${d1}&to=${d1}`));
    expect(all.totals).toMatchObject({ confirmedCount: 2, confirmedMinor: 800_000 });
    expect((await call(occupancyReport, staff, { query: `from=${d1}&to=${d1}` })).status).toBe(403);

    const occupancy = await ok(await call(occupancyReport, op.jar, { query: `from=${d1}&to=${d2}` }));
    expect(occupancy).not.toHaveProperty('slots'); // capacity is the pool (ADR-0016)
    expect(occupancy.pools).toEqual([
      expect.objectContaining({
        poolId: b.poolId,
        quantity: 8,
        usedDays: 1,
        peak: 8,
        peakDay: d1,
        averagePeakRate: 1,
        resourceHours: 8,
      }),
    ]);
    // an archived pool keeps its past usage in the report
    await db().resourcePool.update({ where: { id: b.poolId }, data: { archivedAt: new Date() } });
    const archived = await ok(await call(occupancyReport, op.jar, { query: `from=${d1}&to=${d2}` }));
    expect(archived.pools).toEqual([expect.objectContaining({ poolId: b.poolId, peak: 8 })]);
    expect((await call(occupancyReport, op.jar, { query: `from=${d1}&to=${addDays(d1, 92)}` })).status).toBe(422);

    // agencies have no occupancy report
    const agency = await org('AGENCY', 'Doluluk Acente');
    expect((await call(occupancyReport, agency.jar, { query: `from=${d1}&to=${d1}` })).status).toBe(403);
  });

  it('gives platform admins an overview of counts (FR-RPT-03), nobody else', async () => {
    const admin = await platformAdmin();
    const ctx = (isPlatformAdmin: boolean, id = admin.id): AuthenticatedContext => ({
      requestId: 'test',
      locale: 'tr',
      user: { id, name: 'A', email: 'a@example.com', emailVerified: true, isPlatformAdmin },
      sessionActiveOrganizationId: null,
      headers: new Headers(),
    });
    const counts = await adminPlatformCounts(ctx(true));
    expect(counts.providers.active).toBeGreaterThan(0);
    expect(counts.users.total).toBeGreaterThan(0);
    const volume = await platformBookingVolume(ctx(true));
    expect(volume.created30Days).toBeGreaterThan(0);
    expect(volume.amount30DaysMinor).toBeGreaterThan(0);
    // a user who signed in and then signed out (sessions deleted) still counts as active
    const visitor = await verifiedUser();
    const before = (await adminPlatformCounts(ctx(true))).users.activeLast30Days;
    await db().session.deleteMany({ where: { userId: visitor.id } });
    expect(await db().user.findUniqueOrThrow({ where: { id: visitor.id } })).toMatchObject({
      lastSignInAt: expect.any(Date),
    });
    // (other test files may sign users in meanwhile: the count must not drop)
    expect((await adminPlatformCounts(ctx(true))).users.activeLast30Days).toBeGreaterThanOrEqual(before);
    await expect(adminPlatformCounts(ctx(false))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(platformBookingVolume(ctx(false))).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
