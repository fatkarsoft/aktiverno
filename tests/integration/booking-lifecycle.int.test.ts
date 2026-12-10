import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { POST as postApproveChange } from '@/app/api/v1/bookings/[id]/change/approve/route';
import { POST as postRejectChange } from '@/app/api/v1/bookings/[id]/change/reject/route';
import { POST as postWithdrawChange } from '@/app/api/v1/bookings/[id]/change/withdraw/route';
import { POST as postComplete } from '@/app/api/v1/bookings/[id]/complete/route';
import { POST as postReject } from '@/app/api/v1/bookings/[id]/reject/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { GET as getHistory } from '@/app/api/v1/bookings/[id]/history/route';
import { POST as postNoShow } from '@/app/api/v1/bookings/[id]/no-show/route';
import { POST as postQuoteChange } from '@/app/api/v1/bookings/[id]/quote-change/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { GET as getBooking, PATCH as patchBooking } from '@/app/api/v1/bookings/[id]/route';
import { GET as listBookings } from '@/app/api/v1/bookings/route';
import { db } from '@/infrastructure/database/client';
import { expireHeldBookings } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { wallTimeToUtc } from '@/shared/zoned-time';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot, type Jar } from './fixtures';

/** SPR-008 on the ADR-0016 model: modify (staff, agency, change requests), complete / no-show, history. */
describe('booking lifecycle', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const day = dayAhead(5);
  const at = (time: string) => `${day}T${time}`;
  const reasonOf = async (response: Response) => ((await response.json()) as { reason?: string }).reason;
  const staffBook = async (jar: Jar, body: Record<string, unknown>) => ok(await book(jar, body), 201);
  const requestBooking = async (jar: Jar, providerId: string, body: Record<string, unknown>) =>
    ok(await agencyBook(jar, providerId, body), 201);
  const patch = (jar: Jar, id: string, body: Record<string, unknown>) =>
    call(patchBooking, jar, { id, method: 'PATCH', body });
  /** Resources of the pool held at a start time (bookings and change requests, not released). */
  const usedAt = async (poolId: string, time: string) => {
    const instant = wallTimeToUtc(at(time), TIME_ZONE)!;
    return (
      (
        await db().resourceAllocation.aggregate({
          where: { poolId, releasedAt: null, startsAt: { lte: instant }, endsAt: { gt: instant } },
          _sum: { quantity: true },
        })
      )._sum.quantity ?? 0
    );
  };

  it('lets staff move and resize a booking in one step; a price per resource follows the count', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 12 });
    const b = await staffBook(op.jar, { ...slot(a.activityId, at('09:00'), 2), unitPriceMinor: 75_000 });
    expect(b).toMatchObject({ unitPriceMinor: 75_000, totalMinor: 150_000, version: 0 });

    expect((await patch(op.jar, b.id, { expectedVersion: 5, leadGuestName: 'X Y' })).status).toBe(412);

    const moved = await ok(
      await patch(op.jar, b.id, { expectedVersion: 0, start: at('10:00'), units: 3, pickupInfo: 'Otel A' }),
    );
    expect(moved).toMatchObject({
      start: at('10:00'),
      end: at('11:00'),
      units: 3,
      unitPriceMinor: 75_000,
      totalMinor: 225_000, // 3 ATVs × the entered price per ATV
      pickupInfo: 'Otel A',
    });
    expect(moved.version).toBeGreaterThan(0);
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([0, 3]);

    // Only the resource count, or only the time: the rest stays as it is.
    expect(await ok(await patch(op.jar, b.id, { units: 4 }))).toMatchObject({ start: at('10:00'), units: 4 });
    expect(await ok(await patch(op.jar, b.id, { start: at('11:00') }))).toMatchObject({
      start: at('11:00'),
      units: 4,
      totalMinor: 300_000,
    });
    // People change directly (informational).
    expect(await ok(await patch(op.jar, b.id, { participants: 7 }))).toMatchObject({ participants: 7, units: 4 });

    // Guest details and the price change alone. A typed total drops the price per resource and then stays as it is.
    const edited = await ok(await patch(op.jar, b.id, { leadGuestPhone: '+90 500 000 00 01', totalMinor: 250_000 }));
    expect(edited).toMatchObject({ leadGuestPhone: '+90 500 000 00 01', unitPriceMinor: null, totalMinor: 250_000 });
    expect(await ok(await patch(op.jar, b.id, { units: 2 }))).toMatchObject({ units: 2, totalMinor: 250_000 });
    // A new price per resource sent with a new count is multiplied by the new count, not the old one.
    const repriced = await ok(await patch(op.jar, b.id, { units: 3, unitPriceMinor: 120_000 }));
    expect(repriced).toMatchObject({ units: 3, unitPriceMinor: 120_000, totalMinor: 360_000 });
    // Totals computed from a price per resource must fit: 422 instead of a database error, nothing changes.
    const huge = await patch(op.jar, b.id, { units: 11, unitPriceMinor: 100_000_000 });
    expect(huge.status).toBe(422);
    expect(await reasonOf(huge)).toBe('TOTAL_TOO_LARGE');
    expect(await ok(await call(getBooking, op.jar, { id: b.id }))).toMatchObject({ units: 3, totalMinor: 360_000 });
    const priceAudit = await db().auditLog.findFirstOrThrow({
      where: { targetId: b.id, action: 'booking.price_changed', organizationId: op.organizationId },
    });
    expect(priceAudit.changes).toMatchObject({ unitPriceMinor: null, totalMinor: 250_000 });
  });

  it('changes nothing when the new time does not fit, and resizes within a full time', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 4 });
    const b = await staffBook(op.jar, slot(a.activityId, at('09:00'), 4));
    await staffBook(op.jar, slot(a.activityId, at('10:00'), 3));
    const tooBig = await patch(op.jar, b.id, { start: at('10:00'), units: 2 });
    expect(tooBig.status).toBe(409);
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([4, 3]);
    expect((await ok(await call(getBooking, op.jar, { id: b.id }))).start).toBe(at('09:00'));
    expect(await reasonOf(await patch(op.jar, b.id, { start: at('09:30') }))).toBe('NOT_A_START_TIME');
    // Its own resources count: 4 → 3 at the full time works, and back to 4 too.
    await ok(await patch(op.jar, b.id, { units: 3 }));
    await ok(await patch(op.jar, b.id, { units: 4 }));
    expect(await usedAt(a.poolId, '09:00')).toBe(4);
  });

  it('applies agency changes to pending requests and keeps their hold deadline', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar);
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    const hold = (await db().booking.findUniqueOrThrow({ where: { id: b.id } })).holdExpiresAt;
    expect((await patch(agency.jar, b.id, { totalMinor: 1 })).status).toBe(403);
    expect((await patch(agency.jar, b.id, { unitPriceMinor: 1 })).status).toBe(403);
    // a pending request is priced when it is confirmed, not before
    expect(await reasonOf(await patch(op.jar, b.id, { unitPriceMinor: 1 }))).toBe('PRICE_ON_CONFIRM');
    const changed = await ok(await patch(agency.jar, b.id, { start: at('10:00'), units: 1, agencyReference: 'R2' }));
    expect(changed).toMatchObject({ status: 'PENDING', start: at('10:00'), units: 1, agencyReference: 'R2' });
    expect((await db().booking.findUniqueOrThrow({ where: { id: b.id } })).holdExpiresAt).toEqual(hold);
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([0, 1]);
  });

  it('checks the reviewed version before deciding a request, including a replaced change', async () => {
    const provider = await organization();
    const agency = await organization('AGENCY');
    const other = await organization();
    const a = await activity(provider.jar, { units: 4 });
    const b = await requestBooking(agency.jar, provider.organizationId, slot(a.activityId, at('09:00'), 1));
    const updated = await ok(await patch(agency.jar, b.id, { leadGuestName: 'Updated guest' }));
    const price = { totalMinor: 25000 };
    const reject = { reason: 'No availability' };
    for (const [route, body] of [
      [postConfirm, price],
      [postReject, reject],
    ] as const) {
      expect(
        (await call(route, provider.jar, { id: b.id, body: { ...body, expectedVersion: b.version } })).status,
      ).toBe(412);
      expect((await call(route, other.jar, { id: b.id, body })).status).toBe(404);
      expect((await call(route, agency.jar, { id: b.id, body })).status).toBe(403);
    }
    await ok(await call(postConfirm, provider.jar, { id: b.id, body: { ...price, expectedVersion: updated.version } }));
    const first = await ok(await patch(agency.jar, b.id, { units: 2 }));
    await ok(await call(postWithdrawChange, agency.jar, { id: b.id, body: {} }));
    const next = await ok(await patch(agency.jar, b.id, { units: 3 }));
    for (const [route, body] of [
      [postApproveChange, price],
      [postRejectChange, reject],
    ] as const) {
      const stale = await call(route, provider.jar, { id: b.id, body: { ...body, expectedVersion: first.version } });
      expect(stale.status).toBe(412);
      expect(await reasonOf(stale)).toBe('VERSION_MISMATCH');
    }
    const result = await ok(
      await call(postRejectChange, provider.jar, { id: b.id, body: { ...reject, expectedVersion: next.version } }),
    );
    expect(result).toMatchObject({ units: 1, totalMinor: 25000, pendingChange: null });

    // The other two decisions with the current version (separate requests, since the decisions exclude each other).
    const rejectNow = await requestBooking(agency.jar, provider.organizationId, slot(a.activityId, at('11:00'), 1));
    expect(
      await ok(
        await call(postReject, provider.jar, {
          id: rejectNow.id,
          body: { ...reject, expectedVersion: rejectNow.version },
        }),
      ),
    ).toMatchObject({ status: 'CANCELLED' });
    const approveNow = await ok(await patch(agency.jar, b.id, { units: 2 }));
    expect(
      await ok(
        await call(postApproveChange, provider.jar, {
          id: b.id,
          body: { ...price, expectedVersion: approveNow.version },
        }),
      ),
    ).toMatchObject({ units: 2, totalMinor: 25000, pendingChange: null });
  });

  it('turns an agency change of a confirmed booking into a request: approve moves it, reject keeps it', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 3 });
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));

    // Same time 2 → 3 with only 1 ATV left: its own 2 count, only the difference is held.
    const quote = await ok(await call(postQuoteChange, agency.jar, { id: b.id, body: { units: 3 } }));
    expect(quote).toEqual({ start: at('09:00'), end: at('10:00'), units: 3 });
    const requested = await ok(await patch(agency.jar, b.id, { units: 3 }));
    expect(requested).toMatchObject({
      status: 'CONFIRMED',
      units: 2,
      totalMinor: 200_000, // the agency sees its confirmed price; the change carries none
      pendingChange: { start: at('09:00'), units: 3 },
    });
    expect(await usedAt(a.poolId, '09:00')).toBe(3);
    expect(await reasonOf(await patch(agency.jar, b.id, { start: at('10:00') }))).toBe('CHANGE_PENDING');
    const pending = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}&needsDecision=true` }));
    expect(pending.data.map((x: { id: string }) => x.id)).toEqual([b.id]);

    // Without a new price, the price per resource follows the new count.
    const approved = await ok(await call(postApproveChange, op.jar, { id: b.id, body: {} }));
    expect(approved).toMatchObject({ status: 'CONFIRMED', units: 3, totalMinor: 300_000, pendingChange: null });
    expect(await usedAt(a.poolId, '09:00')).toBe(3);

    // Move to 10:00 → held next to the current resources; rejected → the booking stays at 09:00.
    await ok(await patch(agency.jar, b.id, { start: at('10:00'), units: 2 }));
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([3, 2]);
    const rejected = await ok(await call(postRejectChange, op.jar, { id: b.id, body: { reason: 'Saat dolu' } }));
    expect(rejected).toMatchObject({ start: at('09:00'), units: 3, pendingChange: null });
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([3, 0]);

    // A booking priced by total needs a new price to approve a change; the entered price applies.
    await ok(await patch(op.jar, b.id, { totalMinor: 270_000 }));
    await ok(await patch(agency.jar, b.id, { units: 2 }));
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('PRICE_REQUIRED');
    const priced = await ok(await call(postApproveChange, op.jar, { id: b.id, body: { totalMinor: 190_000 } }));
    expect(priced).toMatchObject({ units: 2, unitPriceMinor: null, totalMinor: 190_000, pendingChange: null });
  });

  it('releases change holds on withdraw, expiry and cancellation', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar);
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    const move = { start: at('10:00') };

    await ok(await patch(agency.jar, b.id, move));
    expect(await usedAt(a.poolId, '10:00')).toBe(2);
    await ok(await call(postWithdrawChange, agency.jar, { id: b.id, body: {} }));
    expect(await usedAt(a.poolId, '10:00')).toBe(0);

    await ok(await patch(agency.jar, b.id, move));
    await db().bookingChange.updateMany({
      where: { bookingId: b.id, status: 'PENDING' },
      data: { holdExpiresAt: new Date(Date.now() - 1000) },
    });
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('HOLD_EXPIRED');
    const queue = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}&needsDecision=true` }));
    expect(queue.data).toEqual([]);
    await expireHeldBookings();
    expect(await db().bookingChange.count({ where: { bookingId: b.id, status: 'EXPIRED' } })).toBe(1);
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([2, 0]);

    await ok(await patch(agency.jar, b.id, move));
    await ok(await call(postCancel, op.jar, { id: b.id, body: { reason: 'Organizasyon iptali' } }));
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([0, 0]);
    expect(await db().bookingChange.count({ where: { bookingId: b.id, status: 'PENDING' } })).toBe(0);
  });

  it('marks outcomes only after the start, by provider staff, and keeps a history per organization', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const other = await organization('AGENCY');
    const a = await activity(op.jar);
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00')));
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

  it('ends a change hold at the booking start, refuses approval after the start, and a no-show frees resources', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar);
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));

    await ok(await patch(agency.jar, b.id, { start: at('10:00') }));
    const row = await db().booking.findUniqueOrThrow({ where: { id: b.id } });
    const change = await db().bookingChange.findFirstOrThrow({ where: { bookingId: b.id, status: 'PENDING' } });
    expect(change.holdExpiresAt.getTime()).toBeLessThanOrEqual(row.startsAt.getTime());

    // The booking starts while the request is open: it can no longer be moved; a no-show releases its resources.
    await db().booking.update({ where: { id: b.id }, data: { startsAt: new Date(Date.now() - 60_000) } });
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toBe('BOOKING_STARTED');
    await ok(await call(postNoShow, op.jar, { id: b.id, body: {} }));
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([0, 0]);
  });

  it('never oversells when several bookings move into the same time at once', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 4 });
    const bookings = await Promise.all([0, 1, 2].map(() => staffBook(op.jar, slot(a.activityId, at('09:00')))));
    await staffBook(op.jar, slot(a.activityId, at('10:00')));
    // 3 free ATVs at 10:00; three bookings try to move there with 2 each → exactly one fits.
    const results = await Promise.all(bookings.map((b) => patch(op.jar, b.id, { start: at('10:00'), units: 2 })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect([await usedAt(a.poolId, '09:00'), await usedAt(a.poolId, '10:00')]).toEqual([2, 3]);
  });

  it('keeps a booking’s interval when only its count changes or a request is approved after the duration changed', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 6 });
    const own = await staffBook(op.jar, slot(a.activityId, at('09:00'), 2));
    const requested = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('12:00'), 1));
    await ok(await call(postConfirm, op.jar, { id: requested.id, body: { unitPriceMinor: 100_000 } }));
    await ok(await patch(agency.jar, requested.id, { start: at('13:00'), end: at('14:00') }));

    // The provider makes the tour 30 minutes and opens it at 09:15: 09:00 is no longer a start time.
    await ok(
      await call(patchActivity, op.jar, {
        id: a.activityId,
        method: 'PATCH',
        body: {
          durationMinutes: 30,
          openingHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: '09:15', close: '19:00' })),
        },
      }),
    );
    // A new count only: the booking keeps 09:00–10:00, and its allocation follows.
    expect(await ok(await patch(op.jar, own.id, { units: 3 }))).toMatchObject({
      start: at('09:00'),
      end: at('10:00'),
      units: 3,
    });
    expect(await usedAt(a.poolId, '09:45')).toBe(3);
    // Sending the same start again is not a move either; an end confirms the saved interval.
    expect(await ok(await patch(op.jar, own.id, { start: at('09:00'), end: at('10:00'), units: 2 }))).toMatchObject({
      end: at('10:00'),
    });
    // A different end with the same start, or an end without a start, is refused instead of silently ignored.
    const wrongEnd = await patch(op.jar, own.id, { start: at('09:00'), end: at('11:00'), units: 3 });
    expect(wrongEnd.status).toBe(409);
    expect(await wrongEnd.json()).toMatchObject({ reason: 'SLOT_CHANGED', end: at('10:00') });
    const endOnly = await patch(op.jar, own.id, { end: at('11:00') });
    expect(endOnly.status).toBe(422);
    expect(await ok(await call(getBooking, op.jar, { id: own.id }))).toMatchObject({ end: at('10:00'), units: 2 });
    // Approving applies the interval the agency asked for (13:00–14:00), not today's 30 minutes.
    expect(await ok(await call(postApproveChange, op.jar, { id: requested.id, body: {} }))).toMatchObject({
      start: at('13:00'),
      end: at('14:00'),
    });
    // A write that was shown the old end is refused instead of booking another interval.
    const stale = await book(op.jar, { ...slot(a.activityId, at('15:15')), end: at('16:15') });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ reason: 'SLOT_CHANGED', end: at('15:45') });
    expect((await book(op.jar, { ...slot(a.activityId, at('15:15')), end: at('15:45') })).status).toBe(201);
  });

  it('handles bookings priced per person before ADR-0015', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 5 });
    const b = await staffBook(op.jar, { ...slot(a.activityId, at('09:00'), 1, 4), unitPriceMinor: 50_000 });
    // Make it what such a booking looks like: no resource count, priced per person, no allocation.
    await db().booking.update({ where: { id: b.id }, data: { units: 0, unitPriceMinor: 50_000, totalMinor: 200_000 } });
    await db().resourceAllocation.deleteMany({ where: { bookingId: b.id } });

    // Guest details (the same people count sent along) change; the billed people count does not change alone.
    expect(await ok(await patch(op.jar, b.id, { leadGuestPhone: '+90 500 000 00 09', participants: 4 }))).toMatchObject(
      {
        leadGuestPhone: '+90 500 000 00 09',
        totalMinor: 200_000,
      },
    );
    expect(await reasonOf(await patch(op.jar, b.id, { participants: 6 }))).toBe('PARTICIPANTS_BILLED');
    expect(await reasonOf(await patch(op.jar, b.id, { start: at('10:00') }))).toBe('UNITS_REQUIRED');
    // Moving it to a resource count keeps the agreed total; the per-person rate is not reused per resource.
    expect(await ok(await patch(op.jar, b.id, { units: 2, participants: 6 }))).toMatchObject({
      units: 2,
      participants: 6,
      unitPriceMinor: null,
      totalMinor: 200_000,
    });
  });

  it('files no change request when an agency repeats the saved start and count', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 3 });
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    expect(await ok(await patch(agency.jar, b.id, { start: at('09:00') }))).toMatchObject({ pendingChange: null });
    expect(await ok(await patch(agency.jar, b.id, { start: at('09:00'), end: at('10:00'), units: 2 }))).toMatchObject({
      pendingChange: null,
    });
    expect(await db().bookingChange.count({ where: { bookingId: b.id } })).toBe(0);
    expect(await ok(await patch(agency.jar, b.id, { units: 3 }))).toMatchObject({ pendingChange: { units: 3 } });
  });

  it('lends an older hold that covers more than the saved interval to a same-start decrease', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 2 });
    const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2));
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));
    // Older bookings could hold their resources with preparation time around the booking: 08:45–10:15.
    await db().resourceAllocation.updateMany({
      where: { bookingId: b.id },
      data: { startsAt: wallTimeToUtc(at('08:45'), TIME_ZONE)!, endsAt: wallTimeToUtc(at('10:15'), TIME_ZONE)! },
    });
    expect(await ok(await call(postQuoteChange, agency.jar, { id: b.id, body: { units: 1 } }))).toMatchObject({
      start: at('09:00'),
      end: at('10:00'),
      units: 1,
    });
    expect(await ok(await patch(agency.jar, b.id, { units: 1 }))).toMatchObject({ pendingChange: { units: 1 } });
    // Nothing is held in addition; rejecting leaves the original hold.
    expect(await db().resourceAllocation.count({ where: { bookingId: b.id, changeId: { not: null } } })).toBe(0);
    await ok(await call(postRejectChange, op.jar, { id: b.id, body: { reason: 'Hayır' } }));
    expect(await usedAt(a.poolId, '08:50')).toBe(2);
    expect(await usedAt(a.poolId, '10:10')).toBe(2);
  });

  it('keeps the billed people count of a per-person booking until its conversion request is approved', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 5 });
    const legacy = async () => {
      const b = await requestBooking(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 1, 4));
      await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 50_000 } }));
      await db().booking.update({
        where: { id: b.id },
        data: { units: 0, unitPriceMinor: 50_000, totalMinor: 200_000 },
      });
      await db().resourceAllocation.deleteMany({ where: { bookingId: b.id } });
      return b.id as string;
    };
    const unchanged = { units: 0, participants: 4, unitPriceMinor: 50_000, totalMinor: 200_000 };

    // Pending, rejected and withdrawn requests leave the billed count; other guest details apply at once.
    const rejected = await legacy();
    expect(
      await ok(await patch(agency.jar, rejected, { units: 2, participants: 6, leadGuestName: 'Yeni Ad' })),
    ).toMatchObject({ ...unchanged, leadGuestName: 'Yeni Ad', pendingChange: { units: 2, participants: 6 } });
    expect(await ok(await call(postRejectChange, op.jar, { id: rejected, body: { reason: 'Hayır' } }))).toMatchObject(
      unchanged,
    );
    const withdrawn = await legacy();
    await ok(await patch(agency.jar, withdrawn, { units: 2, participants: 6 }));
    expect(await ok(await call(postWithdrawChange, agency.jar, { id: withdrawn }))).toMatchObject(unchanged);

    // A legacy booking priced by a typed total (no rate) needs a new price, like any typed total.
    const typed = await legacy();
    await db().booking.update({ where: { id: typed }, data: { unitPriceMinor: null } });
    await ok(await patch(agency.jar, typed, { units: 2, participants: 6 }));
    expect(await reasonOf(await call(postApproveChange, op.jar, { id: typed, body: {} }))).toBe('PRICE_REQUIRED');

    // Approved without a new price: the new counts apply together and the agreed total stays.
    const approved = await legacy();
    await ok(await patch(agency.jar, approved, { units: 2, participants: 6 }));
    expect(await ok(await call(postApproveChange, op.jar, { id: approved, body: {} }))).toMatchObject({
      units: 2,
      participants: 6,
      unitPriceMinor: null,
      totalMinor: 200_000,
      pendingChange: null,
    });
  });
});
