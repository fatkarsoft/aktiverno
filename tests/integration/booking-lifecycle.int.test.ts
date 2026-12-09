import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putRequirements } from '@/app/api/v1/activities/[id]/resource-requirements/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { POST as postApproveChange } from '@/app/api/v1/bookings/[id]/change/approve/route';
import { POST as postRejectChange } from '@/app/api/v1/bookings/[id]/change/reject/route';
import { POST as postWithdrawChange } from '@/app/api/v1/bookings/[id]/change/withdraw/route';
import { POST as postComplete } from '@/app/api/v1/bookings/[id]/complete/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { GET as getHistory } from '@/app/api/v1/bookings/[id]/history/route';
import { POST as postNoShow } from '@/app/api/v1/bookings/[id]/no-show/route';
import { POST as postQuoteChange } from '@/app/api/v1/bookings/[id]/quote-change/route';
import { GET as getBooking, PATCH as patchBooking } from '@/app/api/v1/bookings/[id]/route';
import { GET as listBookings, POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postAgencyBooking } from '@/app/api/v1/providers/[providerId]/bookings/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { db } from '@/infrastructure/database/client';
import { addDays, expireHeldBookings } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-008: modify (staff, agency, change requests), complete / no-show, history. */
describe('booking lifecycle', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const day = addDays(today(), 5);
  const guest = { leadGuestName: 'Zeynep Kaya', leadGuestPhone: '+90 533 000 00 00' };
  const adults = (n: number) => [{ categoryCode: 'ADULT', quantity: n }];

  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const reasonOf = async (response: Response) => ((await response.json()) as { reason?: string }).reason;
  const org = async (kind: 'PROVIDER' | 'AGENCY') => {
    const user = await verifiedUser();
    const { organizationId } = await createOrganization(user, { kind, name: `${kind} ${Math.random()}` });
    return { ...user, organizationId };
  };

  /** Balloon with sessions at 09:00 and 10:00 on `day`: cap per session, harness pool, Adult 1.000 TL. */
  async function balloon(jar: Jar, { cap = 10, harnesses = 50 } = {}) {
    const { id } = await ok(
      await call(postActivity, jar, {
        body: { type: 'Balon', name: 'Balon', bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' },
      }),
      201,
    );
    await ok(
      await call(patchActivity, jar, {
        id,
        method: 'PATCH',
        body: { durationMinutes: 45, sessionCapacity: cap, maxParticipantsPerBooking: 50 },
      }),
    );
    const { id: poolId } = await ok(
      await call(postPool, jar, { body: { name: `Harness ${Math.random()}`, kind: 'X', quantity: harnesses } }),
      201,
    );
    await ok(
      await call(putRequirements, jar, {
        id,
        method: 'PUT',
        body: { requirements: [{ poolId, mode: 'PER_PARTICIPANT', quantity: 1 }] },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    await ok(
      await call(postSchedule, jar, {
        id,
        body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['09:00', '10:00'] },
      }),
      201,
    );
    const sessions = await db().activitySession.findMany({ where: { activityId: id }, orderBy: { startsAt: 'asc' } });
    return { activityId: id as string, nine: sessions[0]!.id, ten: sessions[1]!.id, poolId: poolId as string };
  }

  /** Staff bookings carry the provider's price (ADR-0014): 1.000 TL per person unless the test sends one. */
  const staffBook = async (jar: Jar, body: Record<string, unknown>) =>
    ok(
      await call(postBooking, jar, {
        body: {
          ...guest,
          ...('unitPriceMinor' in body || 'totalMinor' in body ? {} : { unitPriceMinor: 100_000 }),
          ...body,
        },
      }),
      201,
    );
  const agencyBook = async (jar: Jar, providerId: string, body: Record<string, unknown>) =>
    ok(
      await postAgencyBooking(
        new Request(`${BASE_URL}/api/v1/providers/${providerId}/bookings`, {
          method: 'POST',
          headers: { cookie: jar.header(), origin: BASE_URL, 'content-type': 'application/json' },
          body: JSON.stringify({ ...guest, ...body }),
        }),
        { params: Promise.resolve({ providerId }) },
      ),
      201,
    );
  const patch = (jar: Jar, id: string, body: Record<string, unknown>) =>
    call(patchBooking, jar, { id, method: 'PATCH', body });
  const seats = async (sessionId: string) =>
    (await db().activitySession.findUniqueOrThrow({ where: { id: sessionId } })).bookedSeats;
  const heldUnits = async (poolId: string) =>
    (
      await db().resourceAllocation.aggregate({
        where: { poolId, releasedAt: null },
        _sum: { quantity: true },
      })
    )._sum.quantity ?? 0;

  it('lets staff move and resize a booking in one step; a price per person follows the count', async () => {
    const op = await org('PROVIDER');
    const a = await balloon(op.jar, { cap: 20 });
    const b = await staffBook(op.jar, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(2),
      unitPriceMinor: 75_000,
    });
    expect(b).toMatchObject({ unitPriceMinor: 75_000, totalMinor: 150_000, version: 0 });

    const stale = await patch(op.jar, b.id, { expectedVersion: 5, leadGuestName: 'X Y' });
    expect(stale.status).toBe(412);

    const moved = await ok(
      await patch(op.jar, b.id, { expectedVersion: 0, sessionId: a.ten, lines: adults(3), pickupInfo: 'Otel A' }),
    );
    expect(moved).toMatchObject({
      start: `${day}T10:00`,
      seats: 3,
      unitPriceMinor: 75_000,
      totalMinor: 225_000, // 3 people × the entered price per person
      pickupInfo: 'Otel A',
      lines: [{ categoryCode: 'ADULT', quantity: 3 }],
    });
    expect(moved.version).toBeGreaterThan(0);
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([0, 3]);
    expect(await heldUnits(a.poolId)).toBe(3);

    // Guest details and the price change alone. A typed total drops the price per person and then stays as it is.
    const edited = await ok(await patch(op.jar, b.id, { leadGuestPhone: '+90 500 000 00 01', totalMinor: 250_000 }));
    expect(edited).toMatchObject({
      leadGuestPhone: '+90 500 000 00 01',
      unitPriceMinor: null,
      totalMinor: 250_000,
      seats: 3,
    });
    const resized = await ok(await patch(op.jar, b.id, { sessionId: a.ten, lines: adults(2) }));
    expect(resized).toMatchObject({ seats: 2, totalMinor: 250_000 });
    // A new price per person sent with new lines is multiplied by the new count, not the old one.
    const repriced = await ok(
      await patch(op.jar, b.id, { sessionId: a.ten, lines: adults(3), unitPriceMinor: 120_000 }),
    );
    expect(repriced).toMatchObject({ seats: 3, unitPriceMinor: 120_000, totalMinor: 360_000 });
    // Totals computed from a price per person must fit: 422 instead of a database error, nothing changes.
    const huge = await patch(op.jar, b.id, { sessionId: a.ten, lines: adults(11), unitPriceMinor: 100_000_000 });
    expect(huge.status).toBe(422);
    expect(await reasonOf(huge)).toBe('TOTAL_TOO_LARGE');
    expect(await ok(await call(getBooking, op.jar, { id: b.id }))).toMatchObject({ seats: 3, totalMinor: 360_000 });
    // A total typed next to a price per person stays as typed through later changes.
    const typed = await ok(await patch(op.jar, b.id, { unitPriceMinor: 120_000, totalMinor: 300_000 }));
    expect(typed).toMatchObject({ unitPriceMinor: null, totalMinor: 300_000 });
    expect(await ok(await patch(op.jar, b.id, { sessionId: a.nine, lines: adults(2) }))).toMatchObject({
      seats: 2,
      totalMinor: 300_000,
    });
    const priceAudit = await db().auditLog.findFirstOrThrow({
      where: { targetId: b.id, action: 'booking.price_changed', organizationId: op.organizationId },
    });
    expect(priceAudit.changes).toMatchObject({ unitPriceMinor: null, totalMinor: 250_000 });
  });

  it('changes nothing when the new slot does not fit, and resizes within a full session', async () => {
    const op = await org('PROVIDER');
    const a = await balloon(op.jar, { cap: 4 });
    const b = await staffBook(op.jar, { activityId: a.activityId, sessionId: a.nine, lines: adults(4) });
    await staffBook(op.jar, { activityId: a.activityId, sessionId: a.ten, lines: adults(3) });
    const tooBig = await patch(op.jar, b.id, { sessionId: a.ten, lines: adults(2) });
    expect(tooBig.status).toBe(409);
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([4, 3]);
    expect((await ok(await call(getBooking, op.jar, { id: b.id }))).start).toBe(`${day}T09:00`);
    // Its own places count: 4 → 3 in the full session works, and back to 4 too.
    await ok(await patch(op.jar, b.id, { sessionId: a.nine, lines: adults(3) }));
    await ok(await patch(op.jar, b.id, { sessionId: a.nine, lines: adults(4) }));
    expect(await seats(a.nine)).toBe(4);
  });

  it('applies agency changes to pending requests and keeps their hold deadline', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(2),
    });
    const hold = (await db().booking.findUniqueOrThrow({ where: { id: b.id } })).holdExpiresAt;
    expect((await patch(agency.jar, b.id, { totalMinor: 1 })).status).toBe(403);
    expect((await patch(agency.jar, b.id, { unitPriceMinor: 1 })).status).toBe(403);
    // a pending request is priced when it is confirmed, not before
    expect(await reasonOf(await patch(op.jar, b.id, { unitPriceMinor: 1 }))).toBe('PRICE_ON_CONFIRM');
    const changed = await ok(
      await patch(agency.jar, b.id, { sessionId: a.ten, lines: adults(1), agencyReference: 'R2' }),
    );
    expect(changed).toMatchObject({ status: 'PENDING', start: `${day}T10:00`, seats: 1, agencyReference: 'R2' });
    expect((await db().booking.findUniqueOrThrow({ where: { id: b.id } })).holdExpiresAt).toEqual(hold);
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([0, 1]);
  });

  it('turns an agency change of a confirmed booking into a request: approve moves it, reject keeps it', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar, { cap: 3 });
    const b = await agencyBook(agency.jar, op.organizationId, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(2),
    });
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));

    // Same session 2 → 3 with only 1 seat left: its own 2 seats count, only the difference is held.
    const quote = await ok(
      await call(postQuoteChange, agency.jar, { id: b.id, body: { sessionId: a.nine, lines: adults(3) } }),
    );
    expect(quote).toMatchObject({ seats: 3 });
    const requested = await ok(await patch(agency.jar, b.id, { sessionId: a.nine, lines: adults(3) }));
    expect(requested).toMatchObject({
      status: 'CONFIRMED',
      seats: 2,
      totalMinor: 200_000, // the agency sees its confirmed price; the change carries none
      pendingChange: { start: `${day}T09:00`, seats: 3 },
    });
    expect(await seats(a.nine)).toBe(3);
    expect(await heldUnits(a.poolId)).toBe(3);
    const again = await patch(agency.jar, b.id, { sessionId: a.ten, lines: adults(1) });
    expect(await reasonOf(again)).toBe('CHANGE_PENDING');
    const pending = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}&needsDecision=true` }));
    expect(pending.data.map((x: { id: string }) => x.id)).toEqual([b.id]);

    // Without a new price, the price per person follows the new count.
    const approved = await ok(await call(postApproveChange, op.jar, { id: b.id, body: {} }));
    expect(approved).toMatchObject({ status: 'CONFIRMED', seats: 3, totalMinor: 300_000, pendingChange: null });
    expect(await seats(a.nine)).toBe(3);
    expect(await heldUnits(a.poolId)).toBe(3);

    // Move to 10:00 → held next to the current places; rejected → the booking stays at 09:00.
    await ok(await patch(agency.jar, b.id, { sessionId: a.ten, lines: adults(2) }));
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([3, 2]);
    expect(await heldUnits(a.poolId)).toBe(5);
    const rejected = await ok(await call(postRejectChange, op.jar, { id: b.id, body: { reason: 'Saat dolu' } }));
    expect(rejected).toMatchObject({ start: `${day}T09:00`, seats: 3, pendingChange: null });
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([3, 0]);
    expect(await heldUnits(a.poolId)).toBe(3);

    // A change request filed before ADR-0014 (lines with a unit price) can still be approved.
    await ok(await patch(agency.jar, b.id, { sessionId: a.nine, lines: adults(2) }));
    const legacy = await db().bookingChange.findFirstOrThrow({ where: { bookingId: b.id, status: 'PENDING' } });
    await db().bookingChange.update({
      where: { id: legacy.id },
      data: {
        lines: [{ categoryCode: 'ADULT', categoryName: 'Yetişkin', quantity: 2, capacityWeight: 1, unitPriceMinor: 1 }],
      },
    });
    expect(await ok(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toMatchObject({
      seats: 2,
      totalMinor: 200_000,
      pendingChange: null,
    });

    // A booking priced by total needs a new price to approve a change; the entered price applies.
    await ok(await patch(op.jar, b.id, { totalMinor: 270_000 }));
    await ok(await patch(agency.jar, b.id, { sessionId: a.nine, lines: adults(3) }));
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('PRICE_REQUIRED');
    const priced = await ok(await call(postApproveChange, op.jar, { id: b.id, body: { totalMinor: 190_000 } }));
    expect(priced).toMatchObject({ seats: 3, unitPriceMinor: null, totalMinor: 190_000, pendingChange: null });
  });

  it('releases change holds on withdraw, expiry and cancellation', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(2),
    });
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    const move = { sessionId: a.ten, lines: adults(2) };

    await ok(await patch(agency.jar, b.id, move));
    await ok(await call(postWithdrawChange, agency.jar, { id: b.id, body: {} }));
    expect(await seats(a.ten)).toBe(0);

    await ok(await patch(agency.jar, b.id, move));
    await db().bookingChange.updateMany({
      where: { bookingId: b.id, status: 'PENDING' },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('HOLD_EXPIRED');
    await expireHeldBookings();
    expect(await db().bookingChange.count({ where: { bookingId: b.id, status: 'EXPIRED' } })).toBe(1);
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([2, 0]);

    await ok(await patch(agency.jar, b.id, move));
    await ok(await call(postCancel, op.jar, { id: b.id, body: { reason: 'Organizasyon iptali' } }));
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([0, 0]);
    expect(await heldUnits(a.poolId)).toBe(0);
    expect(await db().bookingChange.count({ where: { bookingId: b.id, status: 'PENDING' } })).toBe(0);
  });

  it('marks outcomes only after the start, by provider staff, and keeps a history per organization', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const other = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(1),
    });
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    expect(await reasonOf(await call(postComplete, op.jar, { id: b.id, body: {} }))).toBe('NOT_STARTED');
    expect((await call(postComplete, agency.jar, { id: b.id, body: {} })).status).toBe(403);
    await db().booking.update({ where: { id: b.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    expect(await ok(await call(postNoShow, op.jar, { id: b.id, body: {} }))).toMatchObject({ status: 'NO_SHOW' });
    expect((await call(postComplete, op.jar, { id: b.id, body: {} })).status).toBe(409);

    const history = await ok(await call(getHistory, agency.jar, { id: b.id }));
    expect(history.data.map((e: { action: string }) => e.action)).toEqual([
      'booking.created',
      'booking.confirmed',
      'booking.no_show',
    ]);
    expect(history.data[0]).toMatchObject({ actor: expect.any(String), system: false });
    expect((await call(getHistory, other.jar, { id: b.id })).status).toBe(404);
  });

  it('follow-ups: change hold ends at the booking start, no approval after the start, no-show frees places', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await balloon(op.jar);
    const b = await agencyBook(agency.jar, op.organizationId, {
      activityId: a.activityId,
      sessionId: a.nine,
      lines: adults(2),
    });
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    expect(await reasonOf(await patch(op.jar, b.id, { participants: 5 }))).toBe('PARTICIPANTS_FROM_LINES');

    await ok(await patch(agency.jar, b.id, { sessionId: a.ten, lines: adults(2) }));
    const row = await db().booking.findUniqueOrThrow({ where: { id: b.id } });
    const change = await db().bookingChange.findFirstOrThrow({ where: { bookingId: b.id, status: 'PENDING' } });
    expect(change.holdExpiresAt.getTime()).toBeLessThanOrEqual(row.startsAt.getTime());

    // The booking starts while the request is open: it can no longer be moved; outcomes release a no-show's places.
    await db().booking.update({ where: { id: b.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('BOOKING_STARTED');
    await ok(await call(postNoShow, op.jar, { id: b.id, body: {} }));
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([0, 0]);
    expect(await heldUnits(a.poolId)).toBe(0);
  });

  it('never oversells when several bookings move into the same session at once', async () => {
    const op = await org('PROVIDER');
    const a = await balloon(op.jar, { cap: 4 });
    const bookings = await Promise.all(
      [0, 1, 2].map(() => staffBook(op.jar, { activityId: a.activityId, sessionId: a.nine, lines: adults(1) })),
    );
    await staffBook(op.jar, { activityId: a.activityId, sessionId: a.ten, lines: adults(1) });
    // 3 free seats at 10:00; three bookings try to move there with 2 people each → exactly one fits.
    const results = await Promise.all(bookings.map((b) => patch(op.jar, b.id, { sessionId: a.ten, lines: adults(2) })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect([await seats(a.nine), await seats(a.ten)]).toEqual([2, 3]);
  });
});
