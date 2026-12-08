import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as rental } from '@/app/api/v1/activities/[id]/availability/rental/route';
import { GET as sessionsAvailability } from '@/app/api/v1/activities/[id]/availability/sessions/route';
import { PUT as putRequirements } from '@/app/api/v1/activities/[id]/resource-requirements/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { PATCH as patchSession } from '@/app/api/v1/sessions/[id]/route';
import { db } from '@/infrastructure/database/client';
import { addDays } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-005-T002: availability per session and for rental ranges, from pools, unavailability and caps. */
describe('availability', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const day = addDays(today(), 7); // a week ahead: clear of booking cut-offs

  const provider = async (kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') => {
    const user = await verifiedUser();
    return { ...user, ...(await createOrganization(user, { kind })) };
  };
  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const newActivity = async (jar: Jar, bookingMode: string, bookingUnit: string, fields: Record<string, unknown>) => {
    const { id } = await ok(
      await call(postActivity, jar, { body: { type: 'X', name: 'Test', bookingMode, bookingUnit } }),
      201,
    );
    await ok(await call(patchActivity, jar, { id, method: 'PATCH', body: fields }));
    return id as string;
  };
  const pool = async (jar: Jar, quantity: number) =>
    (await ok(await call(postPool, jar, { body: { name: `Pool ${Math.random()}`, kind: 'ATV', quantity } }), 201))
      .id as string;
  const require = async (jar: Jar, id: string, requirements: unknown[]) =>
    ok(await call(putRequirements, jar, { id, method: 'PUT', body: { requirements } }));
  const block = async (jar: Jar, poolId: string, quantity: number, startsAt: string, endsAt: string) =>
    ok(
      await call(postUnavailability, jar, { body: { poolId, quantity, startsAt, endsAt, reason: 'MAINTENANCE' } }),
      201,
    );

  it('gives remaining seats per session from the cap, booked seats and resources', async () => {
    const op = await provider();
    const id = await newActivity(op.jar, 'SESSION', 'PARTICIPANT', {
      durationMinutes: 60,
      preparationMinutes: 30,
      sessionCapacity: 20,
    });
    const harnesses = await pool(op.jar, 12);
    await require(op.jar, id, [{ poolId: harnesses, mode: 'PER_PARTICIPANT', quantity: 1 }]);
    await ok(
      await call(postSchedule, op.jar, {
        id,
        body: { validFrom: day, validTo: day, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['09:00', '14:00'] },
      }),
      201,
    );
    const query = `from=${day}&to=${day}`;
    const read = async () =>
      (await ok(await call(sessionsAvailability, op.jar, { id, query }))).data as {
        sessionId: string;
        start: string;
        remaining: number;
        bookable: boolean;
        reason: string | null;
      }[];

    let list = await read();
    expect(list.map((s) => [s.start.slice(11), s.remaining, s.reason])).toEqual([
      ['09:00', 12, 'NOT_ACTIVE'],
      ['14:00', 12, 'NOT_ACTIVE'],
    ]);
    await ok(await call(postStatus, op.jar, { id, body: { status: 'ACTIVE' } }));
    // 5 harnesses in maintenance 08:00–08:45 overlap the 09:00 session's preparation (08:30) only
    await block(op.jar, harnesses, 5, `${day}T08:00`, `${day}T08:45`);
    const [morning, afternoon] = list.map((s) => s.sessionId);
    await ok(await call(patchSession, op.jar, { id: afternoon, method: 'PATCH', body: { capacityCap: 4 } }));
    list = await read();
    expect(list.map((s) => [s.remaining, s.bookable, s.reason])).toEqual([
      [7, true, null],
      [4, true, null],
    ]);
    await db().activitySession.update({ where: { id: afternoon }, data: { bookedSeats: 4 } });
    await ok(await call(patchSession, op.jar, { id: morning, method: 'PATCH', body: { status: 'CLOSED' } }));
    list = await read();
    expect(list.map((s) => [s.remaining, s.reason])).toEqual([
      [7, 'CLOSED'],
      [0, 'FULL'],
    ]);
  });

  it('checks rental ranges against the rules and free resources', async () => {
    const op = await provider();
    const atvs = await pool(op.jar, 10);
    const id = await newActivity(op.jar, 'RENTAL', 'RESOURCE', {
      rentalMinMinutes: 60,
      rentalMaxMinutes: 240,
      rentalStepMinutes: 15,
      bufferMinutes: 30,
      openingHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, open: '09:00', close: '19:00' })),
    });
    await require(op.jar, id, [{ poolId: atvs, mode: 'PER_UNIT', quantity: 1 }]);
    await ok(await call(postStatus, op.jar, { id, body: { status: 'ACTIVE' } }));
    const check = async (start: string, end: string) =>
      ok(await call(rental, op.jar, { id, query: `start=${day}T${start}&end=${day}T${end}` }));

    expect(await check('13:00', '14:00')).toMatchObject({ remaining: 10, bookable: true, reasons: [] });
    // 3 ATVs in maintenance from 14:15: a rental until 14:00 still overlaps through its 30-minute buffer
    await block(op.jar, atvs, 3, `${day}T14:15`, `${day}T16:00`);
    expect(await check('13:00', '14:00')).toMatchObject({ remaining: 7, bookable: true });
    expect(await check('10:00', '11:00')).toMatchObject({ remaining: 10 });
    await block(op.jar, atvs, 7, `${day}T15:00`, `${day}T16:00`);
    expect(await check('15:00', '16:00')).toMatchObject({ remaining: 0, bookable: false, reasons: ['FULL'] });

    expect((await check('13:10', '14:10')).reasons).toEqual(['START_NOT_ON_STEP']);
    expect((await check('18:30', '19:30')).reasons).toEqual(['OUTSIDE_OPENING_HOURS']);
    expect((await check('13:00', '13:30')).reasons).toEqual(['DURATION_TOO_SHORT']);
    const far = addDays(today(), 120);
    const beyond = await ok(await call(rental, op.jar, { id, query: `start=${far}T10:00&end=${far}T11:00` }));
    expect(beyond.reasons).toEqual(['BEYOND_HORIZON']);
    const past = addDays(today(), -1);
    expect(
      (await ok(await call(rental, op.jar, { id, query: `start=${past}T10:00&end=${past}T11:00` }))).reasons,
    ).toEqual(['CUTOFF_PASSED']);
    expect((await call(rental, op.jar, { id, query: `start=${day}T11:00&end=${day}T10:00` })).status).toBe(422);
  });

  it('is provider-only, tenant-isolated and mode-specific', async () => {
    const op = await provider();
    const id = await newActivity(op.jar, 'SESSION', 'PARTICIPANT', { durationMinutes: 60 });
    const query = `from=${day}&to=${day}`;
    const agency = await provider('AGENCY');
    const denied = await call(sessionsAvailability, agency.jar, { id, query });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'KIND_REQUIRED' });
    const other = await provider();
    expect((await call(sessionsAvailability, other.jar, { id, query })).status).toBe(404);
    const wrongMode = await call(rental, op.jar, { id, query: `start=${day}T10:00&end=${day}T11:00` });
    expect(wrongMode.status).toBe(409);
    expect(await wrongMode.json()).toMatchObject({ reason: 'NOT_RENTAL_MODE' });
  });
});
