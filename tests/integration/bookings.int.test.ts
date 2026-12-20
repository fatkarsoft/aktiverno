import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as slots } from '@/app/api/v1/activities/[id]/availability/slots/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { GET as getBooking } from '@/app/api/v1/bookings/[id]/route';
import { POST as postQuote } from '@/app/api/v1/bookings/quote/route';
import { GET as listBookings } from '@/app/api/v1/bookings/route';
import { PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { db } from '@/infrastructure/database/client';
import { wallTimeToUtc } from '@/shared/zoned-time';
import { TIME_ZONE } from '@/shared/locale';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, book, dayAhead, ok, organization, resourcePool, slot } from './fixtures';

/**
 * The booking engine (ADR-0016): a booking takes `units` resources of the activity's pool for one of the day's start
 * times, under locks — never more than the pool holds, whatever activities share it.
 */
describe('bookings', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const day = dayAhead(5);
  const at = (time: string) => `${day}T${time}`;

  it('books resources for a start time: price, allocation and availability follow', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 8 });
    const quote = await ok(
      await call(postQuote, op.jar, { body: { activityId: a.activityId, start: at('10:00'), units: 3 } }),
    );
    expect(quote).toEqual({ start: at('10:00'), end: at('11:00'), units: 3 }); // no price in a quote (ADR-0014)

    const created = await ok(await book(op.jar, slot(a.activityId, at('10:00'), 3, 5)), 201);
    expect(created).toMatchObject({
      status: 'CONFIRMED',
      number: expect.any(Number),
      start: at('10:00'),
      end: at('11:00'),
      units: 3,
      participants: 5,
      unitPriceMinor: 90_000,
      totalMinor: 270_000, // 3 ATVs × the entered price per ATV
    });
    expect(await db().resourceAllocation.findMany({ where: { bookingId: created.id } })).toEqual([
      expect.objectContaining({
        poolId: a.poolId,
        quantity: 3,
        releasedAt: null,
        startsAt: wallTimeToUtc(at('10:00'), TIME_ZONE),
        endsAt: wallTimeToUtc(at('11:00'), TIME_ZONE),
      }),
    ]);
    const day10 = (await ok(await call(slots, op.jar, { id: a.activityId, query: `date=${day}` }))).data;
    expect(day10.find((s: { start: string }) => s.start === at('10:00'))).toMatchObject({ remaining: 5 });
    expect(day10.find((s: { start: string }) => s.start === at('11:00'))).toMatchObject({ remaining: 8 });

    expect((await ok(await call(getBooking, op.jar, { id: created.id }))).totalMinor).toBe(270_000);
    const list = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}` }));
    expect(list.data.map((b: { id: string; activityName: string }) => [b.id, b.activityName])).toEqual([
      [created.id, 'Test Turu'],
    ]);
  });

  it('refuses what does not fit: resources, times off the grid, cut-off, horizon, missing price or people', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 4 });
    const tooMany = await book(op.jar, slot(a.activityId, at('10:00'), 5));
    expect(tooMany.status).toBe(409);
    expect(await tooMany.json()).toMatchObject({ code: 'CAPACITY_EXCEEDED', needed: 5, free: 4 });

    for (const start of [at('10:30'), at('19:00'), at('08:00')]) {
      const off = await book(op.jar, slot(a.activityId, start));
      expect(off.status).toBe(422);
      expect(await off.json()).toMatchObject({ reason: 'NOT_A_START_TIME' });
    }
    expect(await (await book(op.jar, slot(a.activityId, `${dayAhead(-1)}T10:00`))).json()).toMatchObject({
      reason: 'CUTOFF_PASSED',
    });
    expect(await (await book(op.jar, slot(a.activityId, `${dayAhead(120)}T10:00`))).json()).toMatchObject({
      reason: 'BEYOND_HORIZON',
    });
    // The end follows from the duration; a different end sent along is refused, the retired model's fields too.
    expect(await (await book(op.jar, { ...slot(a.activityId, at('10:00')), end: at('12:00') })).json()).toMatchObject({
      reason: 'SLOT_CHANGED',
    });
    expect((await book(op.jar, { ...slot(a.activityId, at('10:00')), sessionId: a.activityId })).status).toBe(422);
    expect((await book(op.jar, { ...slot(a.activityId, at('10:00')), leadGuestPhone: 'call me' })).status).toBe(422);
    const { participants: _people, ...noPeople } = slot(a.activityId, at('10:00'));
    expect((await book(op.jar, noPeople)).status).toBe(422);
    const unpriced = await book(op.jar, { ...slot(a.activityId, at('10:00')), noPrice: true });
    expect(await unpriced.json()).toMatchObject({ reason: 'PRICE_REQUIRED' });

    await ok(await call(postStatus, op.jar, { id: a.activityId, body: { status: 'DRAFT' } }));
    expect(await (await book(op.jar, slot(a.activityId, at('10:00')))).json()).toMatchObject({
      reason: 'ACTIVITY_NOT_ACTIVE',
    });
    expect(await db().booking.count({ where: { activityId: a.activityId } })).toBe(0);
  });

  it('never oversells a pool under concurrent bookings', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 10 });
    const results = await Promise.all(Array.from({ length: 16 }, () => book(op.jar, slot(a.activityId, at('10:00')))));
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 409)).toHaveLength(6);
    const allocated = await db().resourceAllocation.aggregate({
      where: { poolId: a.poolId, releasedAt: null },
      _sum: { quantity: true },
    });
    expect(allocated._sum.quantity).toBe(10);
  }, 30_000);

  it('shares a pool between activities of different durations, and counts maintenance', async () => {
    const op = await organization();
    const poolId = await resourcePool(op.jar, 5);
    const short = await activity(op.jar, { poolId, duration: 60, name: 'Kısa tur' });
    const long = await activity(op.jar, { poolId, duration: 120, name: 'Uzun tur' });
    // 09:00–11:00 (long) and 10:00–11:00 (short) compete for the same 5 ATVs between 10:00 and 11:00.
    const results = await Promise.all([
      ...Array.from({ length: 4 }, () => book(op.jar, slot(long.activityId, at('09:00')))),
      ...Array.from({ length: 4 }, () => book(op.jar, slot(short.activityId, at('10:00')))),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    const shortDay = (await ok(await call(slots, op.jar, { id: short.activityId, query: `date=${day}` }))).data;
    expect(shortDay.find((s: { start: string }) => s.start === at('10:00'))).toMatchObject({
      remaining: 0,
      reason: 'FULL',
    });
    expect(shortDay.find((s: { start: string }) => s.start === at('11:00'))).toMatchObject({ remaining: 5 });
    const longDay = (await ok(await call(slots, op.jar, { id: long.activityId, query: `date=${day}` }))).data;
    expect(longDay.map((s: { start: string }) => s.start.slice(11))).toEqual([
      '09:00',
      '11:00',
      '13:00',
      '15:00',
      '17:00',
    ]);

    // The pool is full 10:00–11:00: maintenance there is refused; from 12:00 everything is free again.
    const blocked = await call(postUnavailability, op.jar, {
      body: { poolId, quantity: 1, startsAt: at('10:00'), endsAt: at('11:00'), reason: 'MAINTENANCE' },
    });
    expect(await blocked.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT' });
    await ok(
      await call(postUnavailability, op.jar, {
        body: { poolId, quantity: 2, startsAt: at('12:00'), endsAt: at('13:00'), reason: 'MAINTENANCE' },
      }),
      201,
    );
    expect(await (await book(op.jar, slot(short.activityId, at('12:00'), 4))).json()).toMatchObject({
      code: 'CAPACITY_EXCEEDED',
      free: 3,
    });
    expect((await book(op.jar, slot(short.activityId, at('12:00'), 3))).status).toBe(201);
  }, 30_000);

  it('counts maintenance when activities of different durations compete for a pool concurrently', async () => {
    const op = await organization();
    const poolId = await resourcePool(op.jar, 5);
    const short = await activity(op.jar, { poolId, duration: 60, name: 'Kısa tur' });
    const long = await activity(op.jar, { poolId, duration: 120, name: 'Uzun tur' });
    // One of the 5 ATVs is in maintenance during the shared hour (10:00–11:00): 4 are left there.
    await ok(
      await call(postUnavailability, op.jar, {
        body: { poolId, quantity: 1, startsAt: at('10:00'), endsAt: at('11:00'), reason: 'MAINTENANCE' },
      }),
      201,
    );
    const results = await Promise.all([
      ...Array.from({ length: 4 }, () => book(op.jar, slot(long.activityId, at('09:00')))),
      ...Array.from({ length: 4 }, () => book(op.jar, slot(short.activityId, at('10:00')))),
    ]);
    expect(results.filter((r) => r.status === 201)).toHaveLength(4);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    const overlapping = await db().resourceAllocation.aggregate({
      where: {
        poolId,
        releasedAt: null,
        startsAt: { lt: new Date(`${at('11:00')}:00+03:00`) },
        endsAt: { gt: new Date(`${at('10:00')}:00+03:00`) },
      },
      _sum: { quantity: true },
    });
    expect(overlapping._sum.quantity).toBe(4);
  }, 30_000);

  it('cancels and releases; the pool cannot shrink below what is booked', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 4 });
    const created = await ok(await book(op.jar, slot(a.activityId, at('10:00'), 4)), 201);
    expect(await (await book(op.jar, slot(a.activityId, at('10:00')))).json()).toMatchObject({
      code: 'CAPACITY_EXCEEDED',
    });
    const shrink = await call(patchPool, op.jar, { id: a.poolId, method: 'PATCH', body: { quantity: 3 } });
    expect(await shrink.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT', minimum: 4 });
    expect(
      await (await call(patchPool, op.jar, { id: a.poolId, method: 'PATCH', body: { archived: true } })).json(),
    ).toMatchObject({ reason: expect.stringMatching(/POOL_IN_USE|POOL_HAS_BOOKINGS/) });

    const cancelled = await ok(
      await call(postCancel, op.jar, { id: created.id, body: { reason: 'Müşteri vazgeçti' } }),
    );
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Müşteri vazgeçti' });
    expect(await db().resourceAllocation.count({ where: { bookingId: created.id, releasedAt: null } })).toBe(0);
    expect((await call(postCancel, op.jar, { id: created.id, body: { reason: 'tekrar' } })).status).toBe(409);
    expect((await book(op.jar, slot(a.activityId, at('10:00'), 4))).status).toBe(201);
    expect((await call(patchPool, op.jar, { id: a.poolId, method: 'PATCH', body: { quantity: 3 } })).status).toBe(409);
  });

  it('is idempotent with an Idempotency-Key, also under concurrent retries and for the last places', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 2 });
    const body = slot(a.activityId, at('10:00'), 2);
    const [first, second] = await Promise.all([book(op.jar, body, 'key-1'), book(op.jar, body, 'key-1')]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect((await first.json()).id).toBe((await second.json()).id);
    expect(await db().booking.count({ where: { activityId: a.activityId } })).toBe(1);
    const reused = await book(op.jar, { ...body, units: 1 }, 'key-1');
    expect(reused.status).toBe(422);
    expect(await reused.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('takes a typed total over the price per unit (audited) and isolates tenants', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 10 });
    const manual = await ok(
      await book(op.jar, { ...slot(a.activityId, at('10:00'), 2), unitPriceMinor: 90_000, totalMinor: 150_000 }),
      201,
    );
    // the typed total wins and stays fixed (no price per unit kept to recompute it)
    expect(manual).toMatchObject({ unitPriceMinor: null, totalMinor: 150_000 });
    const audit = await db().auditLog.findFirstOrThrow({ where: { targetId: manual.id, action: 'booking.created' } });
    expect(audit.changes).toMatchObject({ unitPriceMinor: null, totalMinor: 150_000 });

    const agency = await organization('AGENCY');
    expect(await (await book(agency.jar, slot(a.activityId, at('10:00')))).json()).toMatchObject({
      reason: 'KIND_REQUIRED',
    });
    const other = await organization();
    expect((await book(other.jar, slot(a.activityId, at('10:00')))).status).toBe(404);
    expect((await call(getBooking, other.jar, { id: manual.id })).status).toBe(404);
    expect((await call(postCancel, other.jar, { id: manual.id, body: { reason: 'x y' } })).status).toBe(404);
  });

  it('numbers bookings in one sequence and shows them only to their provider and agency', async () => {
    const op = await organization();
    const strangers = [await organization('AGENCY'), await organization()];
    const a = await activity(op.jar, { units: 4 });
    const first = await ok(await book(op.jar, slot(a.activityId, at('09:00'))), 201);
    const second = await ok(await book(op.jar, slot(a.activityId, at('11:00'))), 201);
    expect(Number.isInteger(first.number) && first.number >= 1001).toBe(true);
    expect(second.number).toBeGreaterThan(first.number);
    for (const stranger of strangers) {
      expect((await call(getBooking, stranger.jar, { id: first.id })).status).toBe(404);
    }
  });
});
