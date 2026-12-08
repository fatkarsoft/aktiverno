import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as sessionsAvailability } from '@/app/api/v1/activities/[id]/availability/sessions/route';
import { PUT as putPrices } from '@/app/api/v1/activities/[id]/prices/route';
import { PUT as putRequirements } from '@/app/api/v1/activities/[id]/resource-requirements/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { PUT as putSchedule } from '@/app/api/v1/schedules/[id]/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { GET as getBooking } from '@/app/api/v1/bookings/[id]/route';
import { POST as postQuote } from '@/app/api/v1/bookings/quote/route';
import { GET as listBookings, POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { PATCH as patchSession } from '@/app/api/v1/sessions/[id]/route';
import { db } from '@/infrastructure/database/client';
import { addDays } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-006: the booking engine — allocation under locks, no overbooking under concurrency, prices, cancellation. */
describe('bookings', () => {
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
  const guest = { leadGuestName: 'Ayşe Yılmaz', leadGuestPhone: '+90 555 000 00 00' };

  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const provider = async (kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') => {
    const user = await verifiedUser();
    return { ...user, ...(await createOrganization(user, { kind })) };
  };
  const pool = async (jar: Jar, quantity: number) =>
    (await ok(await call(postPool, jar, { body: { name: `P ${Math.random()}`, kind: 'X', quantity } }), 201))
      .id as string;

  /** A session activity booked by people: harness pool, 09:00 on `day`, Adult 2.500 TL / Child 1.250 TL. */
  async function sessionActivity(jar: Jar, opts: { harnesses?: number; cap?: number } = {}) {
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
        body: { durationMinutes: 60, sessionCapacity: opts.cap ?? null, maxParticipantsPerBooking: 50 },
      }),
    );
    const harnessPool = opts.harnesses !== undefined ? await pool(jar, opts.harnesses) : null;
    if (harnessPool) {
      await ok(
        await call(putRequirements, jar, {
          id,
          method: 'PUT',
          body: { requirements: [{ poolId: harnessPool, mode: 'PER_PARTICIPANT', quantity: 1 }] },
        }),
      );
    }
    await ok(
      await call(putPrices, jar, {
        id,
        method: 'PUT',
        body: { prices: [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 250_000 }] },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    await ok(
      await call(postSchedule, jar, {
        id,
        body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['09:00'] },
      }),
      201,
    );
    const session = await db().activitySession.findFirstOrThrow({ where: { activityId: id } });
    return { activityId: id as string, sessionId: session.id, poolId: harnessPool };
  }

  /** A rental by ATV count: pool of `atvs`, open 09–19 daily, 900 TL per ATV. */
  async function rentalActivity(jar: Jar, atvs: number) {
    const atvPool = await pool(jar, atvs);
    const { id } = await ok(
      await call(postActivity, jar, {
        body: { type: 'ATV', name: 'ATV', bookingMode: 'RENTAL', bookingUnit: 'RESOURCE' },
      }),
      201,
    );
    await ok(
      await call(patchActivity, jar, {
        id,
        method: 'PATCH',
        body: {
          rentalMinMinutes: 60,
          rentalMaxMinutes: 240,
          rentalStepMinutes: 15,
          bufferMinutes: 15,
          openingHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: '09:00', close: '19:00' })),
        },
      }),
    );
    await ok(
      await call(putRequirements, jar, {
        id,
        method: 'PUT',
        body: { requirements: [{ poolId: atvPool, mode: 'PER_UNIT', quantity: 1 }] },
      }),
    );
    await ok(
      await call(putPrices, jar, {
        id,
        method: 'PUT',
        body: { prices: [{ categoryCode: null, validFrom: null, validTo: null, amountMinor: 90_000 }] },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    return { activityId: id as string, poolId: atvPool };
  }

  const book = (jar: Jar, body: Record<string, unknown>, key?: string) => {
    const headers = new Headers({ cookie: jar.header(), origin: BASE_URL, 'content-type': 'application/json' });
    if (key) headers.set('idempotency-key', key);
    return postBooking(
      new Request(`${BASE_URL}/api/v1/bookings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...guest, ...body }),
      }),
    );
  };
  const adults = (n: number) => [{ categoryCode: 'ADULT', quantity: n }];

  it('books a session: seats, resources, price snapshot and availability follow', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 12, cap: 20 });
    const quote = await ok(
      await call(postQuote, op.jar, { body: { activityId: a.activityId, sessionId: a.sessionId, lines: adults(3) } }),
    );
    expect(quote).toMatchObject({ start: `${day}T09:00`, seats: 3, listTotalMinor: 750_000 });

    const created = await ok(
      await book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(3) }),
      201,
    );
    expect(created).toMatchObject({
      status: 'CONFIRMED',
      reference: expect.stringMatching(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/),
      seats: 3,
      participants: 3,
      listTotalMinor: 750_000,
      totalMinor: 750_000,
      priceOverridden: false,
      lines: [{ categoryCode: 'ADULT', categoryName: 'Yetişkin', quantity: 3, unitPriceMinor: 250_000 }],
    });
    expect((await db().activitySession.findUniqueOrThrow({ where: { id: a.sessionId } })).bookedSeats).toBe(3);
    expect(await db().resourceAllocation.findMany({ where: { bookingId: created.id } })).toEqual([
      expect.objectContaining({ poolId: a.poolId, quantity: 3, releasedAt: null }),
    ]);
    const availability = await ok(
      await call(sessionsAvailability, op.jar, { id: a.activityId, query: `from=${day}&to=${day}` }),
    );
    expect(availability.data[0]).toMatchObject({ remaining: 9 }); // 12 harnesses − 3 (cap 20 − 3 = 17)

    // list, detail, prices are a snapshot
    await ok(
      await call(putPrices, op.jar, {
        id: a.activityId,
        method: 'PUT',
        body: { prices: [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 1 }] },
      }),
    );
    expect((await ok(await call(getBooking, op.jar, { id: created.id }))).totalMinor).toBe(750_000);
    const list = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}` }));
    expect(list.data.map((b: { id: string; activityName: string }) => [b.id, b.activityName])).toEqual([
      [created.id, 'Balon'],
    ]);
  });

  it('refuses what does not fit: cap, resources, closed, unknown types, limits, missing price', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 4, cap: 6 });
    const base = { activityId: a.activityId, sessionId: a.sessionId };
    const tooMany = await book(op.jar, { ...base, lines: adults(5) });
    expect(tooMany.status).toBe(409);
    expect(await tooMany.json()).toMatchObject({ code: 'CAPACITY_EXCEEDED', needed: 5, free: 4 });
    const unknown = await book(op.jar, { ...base, lines: [{ categoryCode: 'GHOST', quantity: 1 }] });
    expect(await unknown.json()).toMatchObject({ reason: 'UNKNOWN_CATEGORY' });
    expect((await book(op.jar, { ...base, units: 2 })).status).toBe(422);
    expect((await book(op.jar, { ...base, lines: adults(1), leadGuestPhone: 'call me' })).status).toBe(422);

    await ok(await call(patchSession, op.jar, { id: a.sessionId, method: 'PATCH', body: { capacityCap: 2 } }));
    const capped = await book(op.jar, { ...base, lines: adults(3) });
    expect(await capped.json()).toMatchObject({ code: 'CAPACITY_EXCEEDED', remaining: 2 });
    await ok(await call(patchSession, op.jar, { id: a.sessionId, method: 'PATCH', body: { status: 'CLOSED' } }));
    expect(await (await book(op.jar, { ...base, lines: adults(1) })).json()).toMatchObject({
      reason: 'SESSION_NOT_OPEN',
    });

    // a category without a price cannot be booked
    const b = await sessionActivity(op.jar, { harnesses: 10 });
    await db().participantCategory.create({
      data: {
        id: crypto.randomUUID(),
        organizationId: op.organizationId,
        activityId: b.activityId,
        code: 'CHILD',
        name: 'Çocuk',
        capacityWeight: 1,
      },
    });
    const unpriced = await book(op.jar, {
      activityId: b.activityId,
      sessionId: b.sessionId,
      lines: [{ categoryCode: 'CHILD', quantity: 1 }],
    });
    expect(await unpriced.json()).toMatchObject({ reason: 'PRICE_MISSING', categoryCode: 'CHILD' });
  });

  it('never oversells a pool under concurrent bookings (sessions)', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 10 });
    const results = await Promise.all(
      Array.from({ length: 16 }, () =>
        book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(1) }),
      ),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(10);
    expect(statuses.filter((s) => s === 409)).toHaveLength(6);
    const allocated = await db().resourceAllocation.aggregate({
      where: { poolId: a.poolId!, releasedAt: null },
      _sum: { quantity: true },
    });
    expect(allocated._sum.quantity).toBe(10);
    expect((await db().activitySession.findUniqueOrThrow({ where: { id: a.sessionId } })).bookedSeats).toBe(10);
  }, 30_000);

  it('never exceeds a session cap under concurrent bookings', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { cap: 5 });
    const results = await Promise.all(
      Array.from({ length: 9 }, () =>
        book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(1) }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect((await db().activitySession.findUniqueOrThrow({ where: { id: a.sessionId } })).bookedSeats).toBe(5);
  }, 30_000);

  it('never oversells rentals with overlapping ranges, and counts buffers and maintenance', async () => {
    const op = await provider();
    const r = await rentalActivity(op.jar, 5);
    // overlapping ranges 10:00–12:00, 11:00–13:00, 11:30–12:30 … all compete for the same 5 ATVs at 11:30
    const ranges = [
      ['10:00', '12:00'],
      ['11:00', '13:00'],
      ['11:30', '12:30'],
      ['11:15', '12:15'],
      ['10:30', '11:45'],
      ['11:00', '12:00'],
      ['11:30', '13:30'],
      ['11:00', '13:00'],
    ];
    const results = await Promise.all(
      ranges.map(([s, e]) =>
        book(op.jar, { activityId: r.activityId, start: `${day}T${s}`, end: `${day}T${e}`, units: 1 }),
      ),
    );
    expect(results.filter((x) => x.status === 201)).toHaveLength(5);
    expect(results.filter((x) => x.status === 409)).toHaveLength(3);

    // 13:45 start: buffer of the 11:30–13:30 rental (until 13:45) is over; 3 ATVs of the morning are back
    const later = await book(op.jar, {
      activityId: r.activityId,
      start: `${day}T13:45`,
      end: `${day}T14:45`,
      units: 5,
    });
    expect(later.status).toBe(201);
    expect((await later.json()).totalMinor).toBe(450_000);
    const blocked = await call(postUnavailability, op.jar, {
      body: { poolId: r.poolId, quantity: 1, startsAt: `${day}T14:00`, endsAt: `${day}T15:00`, reason: 'MAINTENANCE' },
    });
    expect(await blocked.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT' });
    expect(
      await (
        await book(op.jar, { activityId: r.activityId, start: `${day}T13:10`, end: `${day}T14:10`, units: 1 })
      ).json(),
    ).toMatchObject({
      reason: 'RENTAL_RULES',
    });
  }, 30_000);

  it('cancels and releases; capacity cannot be reduced below what is booked', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 4, cap: 10 });
    const created = await ok(
      await book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(4) }),
      201,
    );
    expect(
      await (await book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(1) })).json(),
    ).toMatchObject({
      code: 'CAPACITY_EXCEEDED',
    });

    const shrink = await call(patchPool, op.jar, { id: a.poolId!, method: 'PATCH', body: { quantity: 3 } });
    expect(await shrink.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT', minimum: 4 });
    expect(
      await (await call(patchPool, op.jar, { id: a.poolId!, method: 'PATCH', body: { archived: true } })).json(),
    ).toMatchObject({
      reason: expect.stringMatching(/POOL_IN_USE|POOL_HAS_BOOKINGS/),
    });
    expect(
      await (await call(patchSession, op.jar, { id: a.sessionId, method: 'PATCH', body: { capacityCap: 3 } })).json(),
    ).toMatchObject({
      reason: 'CAPACITY_CONFLICT',
    });
    expect(
      await (
        await call(patchSession, op.jar, { id: a.sessionId, method: 'PATCH', body: { status: 'CANCELLED' } })
      ).json(),
    ).toMatchObject({
      reason: 'SESSION_HAS_BOOKINGS',
    });

    const cancelled = await ok(
      await call(postCancel, op.jar, { id: created.id, body: { reason: 'Müşteri vazgeçti' } }),
    );
    expect(cancelled).toMatchObject({ status: 'CANCELLED', cancelReason: 'Müşteri vazgeçti' });
    expect((await db().activitySession.findUniqueOrThrow({ where: { id: a.sessionId } })).bookedSeats).toBe(0);
    expect(await db().resourceAllocation.count({ where: { bookingId: created.id, releasedAt: null } })).toBe(0);
    expect((await call(postCancel, op.jar, { id: created.id, body: { reason: 'tekrar' } })).status).toBe(409);
    expect((await book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(4) })).status).toBe(
      201,
    );
    expect((await call(patchPool, op.jar, { id: a.poolId!, method: 'PATCH', body: { quantity: 3 } })).status).toBe(409);
  });

  it('is idempotent with an Idempotency-Key, also under concurrent retries', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 10 });
    const body = { activityId: a.activityId, sessionId: a.sessionId, lines: adults(2) };
    const [first, second] = await Promise.all([book(op.jar, body, 'key-1'), book(op.jar, body, 'key-1')]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    expect((await first.json()).id).toBe((await second.json()).id);
    expect(await db().booking.count({ where: { activityId: a.activityId } })).toBe(1);
    const reused = await book(op.jar, { ...body, lines: adults(3) }, 'key-1');
    expect(reused.status).toBe(422);
    expect(await reused.json()).toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
  });

  it('answers a concurrent retry with the booking even when it took the last places', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 2 });
    const body = { activityId: a.activityId, sessionId: a.sessionId, lines: adults(2) };
    const [x, y] = await Promise.all([book(op.jar, body, 'last-places'), book(op.jar, body, 'last-places')]);
    expect([x.status, y.status].sort()).toEqual([200, 201]);
    expect((await x.json()).id).toBe((await y.json()).id);
  });

  it('keeps sessions that bookings depend on (resource bookings, cancelled bookings)', async () => {
    const op = await provider();
    // a session activity booked by resource count: bookings take no seats but still depend on the session
    const boats = await pool(op.jar, 3);
    const { id } = await ok(
      await call(postActivity, op.jar, {
        body: { type: 'Tekne', name: 'Tekne', bookingMode: 'SESSION', bookingUnit: 'RESOURCE' },
      }),
      201,
    );
    await ok(await call(patchActivity, op.jar, { id, method: 'PATCH', body: { durationMinutes: 120 } }));
    await ok(
      await call(putRequirements, op.jar, {
        id,
        method: 'PUT',
        body: { requirements: [{ poolId: boats, mode: 'PER_UNIT', quantity: 1 }] },
      }),
    );
    await ok(
      await call(putPrices, op.jar, {
        id,
        method: 'PUT',
        body: { prices: [{ categoryCode: null, validFrom: null, validTo: null, amountMinor: 500_000 }] },
      }),
    );
    await ok(await call(postStatus, op.jar, { id, body: { status: 'ACTIVE' } }));
    const plan = await ok(
      await call(postSchedule, op.jar, {
        id,
        body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['10:00'] },
      }),
      201,
    );
    const session = await db().activitySession.findFirstOrThrow({ where: { activityId: id } });
    const booking = await ok(await book(op.jar, { activityId: id, sessionId: session.id, units: 2 }), 201);
    const refused = await call(patchSession, op.jar, {
      id: session.id,
      method: 'PATCH',
      body: { status: 'CANCELLED' },
    });
    expect(await refused.json()).toMatchObject({ reason: 'SESSION_HAS_BOOKINGS' });

    // after the booking is cancelled, editing the plan away from 10:00 still works; the session stays for the record
    await ok(await call(postCancel, op.jar, { id: booking.id, body: { reason: 'Hava' } }));
    const moved = await call(putSchedule, op.jar, {
      id: plan.schedule.id,
      method: 'PUT',
      body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['14:00'] },
    });
    expect(moved.status).toBe(200);
    expect(await db().activitySession.count({ where: { id: session.id } })).toBe(1);
  });

  it('lets staff set a manual total (audited) and isolates tenants', async () => {
    const op = await provider();
    const a = await sessionActivity(op.jar, { harnesses: 10 });
    const manual = await ok(
      await book(op.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(2), totalMinor: 400_000 }),
      201,
    );
    expect(manual).toMatchObject({ listTotalMinor: 500_000, totalMinor: 400_000, priceOverridden: true });
    const audit = await db().auditLog.findFirstOrThrow({ where: { targetId: manual.id, action: 'booking.created' } });
    expect(audit.changes).toMatchObject({ priceOverridden: true, totalMinor: 400_000 });

    const agency = await provider('AGENCY');
    const denied = await book(agency.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(1) });
    expect(await denied.json()).toMatchObject({ reason: 'KIND_REQUIRED' });
    const other = await provider();
    expect((await book(other.jar, { activityId: a.activityId, sessionId: a.sessionId, lines: adults(1) })).status).toBe(
      404,
    );
    expect((await call(getBooking, other.jar, { id: manual.id })).status).toBe(404);
    expect((await call(postCancel, other.jar, { id: manual.id, body: { reason: 'x y' } })).status).toBe(404);
  });
});
