import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { GET as listSchedules, POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { GET as listSessions, POST as postSession } from '@/app/api/v1/activities/[id]/sessions/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postMember } from '@/app/api/v1/members/route';
import { DELETE as deleteSchedule, PUT as putSchedule } from '@/app/api/v1/schedules/[id]/route';
import { PATCH as patchSession } from '@/app/api/v1/sessions/[id]/route';
import { db } from '@/infrastructure/database/client';
import { addDays, rollSessionsForward, SESSION_HORIZON_DAYS } from '@/modules/reservations';
import { occurrences } from '@/modules/reservations/domain/schedule';
import { uuidv7 } from '@/shared/ids';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime, wallTimeToUtc } from '@/shared/zoned-time';
import { call, createOrganization, setPassword, signIn, verifiedUser } from './api-client';
import { restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-005-T001: schedules and sessions of SESSION-mode activities against the real database. */
describe('schedules and sessions', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const horizon = () => addDays(today(), SESSION_HORIZON_DAYS);

  const provider = async (kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') => {
    const user = await verifiedUser();
    return { ...user, ...(await createOrganization(user, { kind })) };
  };
  const activity = async (jar: Jar, fields: Record<string, unknown> = {}) => {
    const response = await call(postActivity, jar, {
      body: { type: 'Balon', name: 'Gün doğumu', bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' },
    });
    const id = (await response.json()).id as string;
    if (Object.keys(fields).length > 0) {
      const patched = await call(patchActivity, jar, { id, method: 'PATCH', body: fields });
      if (patched.status !== 200) throw new Error(`activity patch failed: ${patched.status}`);
    }
    return id;
  };
  const schedule = (jar: Jar, activityId: string, body: Record<string, unknown>) =>
    call(postSchedule, jar, { id: activityId, body });
  const sessions = async (jar: Jar, activityId: string, from = today(), to = addDays(today(), 62)) =>
    (await (await call(listSessions, jar, { id: activityId, query: `from=${from}&to=${to}` })).json()).data as {
      id: string;
      start: string;
      startsAt: string;
      endsAt: string;
      status: string;
      scheduleId: string | null;
      effectiveCap: number | null;
    }[];
  /** A booking row on a session, as the booking engine writes it (seats are kept in sync like a real booking). */
  const bookOn = async (organizationId: string, activityId: string, sessionId: string, seats: number) => {
    const session = await db().activitySession.findUniqueOrThrow({ where: { id: sessionId } });
    await db().activitySession.update({ where: { id: sessionId }, data: { bookedSeats: { increment: seats } } });
    return db().booking.create({
      data: {
        id: uuidv7(),
        reference: `T-${uuidv7().slice(-8)}`,
        organizationId,
        activityId,
        sessionId,
        startsAt: session.startsAt,
        endsAt: session.endsAt,
        status: 'CONFIRMED',
        seats,
        participants: seats,
        leadGuestName: 'Test',
        leadGuestPhone: '+90 555 000 00 00',
        listTotalMinor: 0,
        totalMinor: 0,
        createdByUserId: 'test',
      },
    });
  };
  const futureStarts = (rule: Parameters<typeof occurrences>[0]) =>
    occurrences(rule, today(), horizon()).filter((wall) => wallTimeToUtc(wall, TIME_ZONE)! > new Date());

  it('generates sessions for three months on the chosen weekdays at local times', async () => {
    const op = await provider();
    const id = await activity(op.jar, { durationMinutes: 90, sessionCapacity: 20 });
    const rule = { validFrom: today(), validTo: null, weekdays: [6, 7], startTimes: ['17:00', '07:00'] };
    const response = await schedule(op.jar, id, { name: 'Hafta sonu', ...rule });
    expect(response.status).toBe(201);
    const body = await response.json();
    const expected = futureStarts({ ...rule, startTimes: ['07:00', '17:00'] });
    expect(body).toMatchObject({
      schedule: { name: 'Hafta sonu', weekdays: [6, 7], startTimes: ['07:00', '17:00'] },
      created: expected.length,
      removed: 0,
    });
    const all = await db().activitySession.findMany({ where: { activityId: id }, orderBy: { startsAt: 'asc' } });
    expect(all.map((s) => utcToWallTime(s.startsAt, TIME_ZONE))).toEqual(expected);
    // 07:00 in Istanbul is 04:00 UTC; sessions last the activity's duration
    const first = all[0]!;
    expect(first.startsAt.toISOString().slice(11, 16)).toMatch(/^(04|14):00$/);
    expect(first.endsAt.getTime() - first.startsAt.getTime()).toBe(90 * 60_000);
    const listed = await sessions(op.jar, id);
    expect(listed[0]).toMatchObject({ status: 'OPEN', effectiveCap: 20, scheduleId: body.schedule.id });
    expect((await (await call(listSchedules, op.jar, { id })).json()).data).toHaveLength(1);
  });

  it('follows schedule changes without touching closed or booked sessions', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const rule = {
      validFrom: today(),
      validTo: addDays(today(), 20),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      startTimes: ['09:00'],
    };
    const created = await (await schedule(op.jar, id, rule)).json();
    const [s1, s2, s3] = (await sessions(op.jar, id)).slice(-3);
    expect((await call(patchSession, op.jar, { id: s1!.id, method: 'PATCH', body: { status: 'CLOSED' } })).status).toBe(
      200,
    );
    await bookOn(op.organizationId, id, s2!.id, 2);

    const changed = await call(putSchedule, op.jar, {
      id: created.schedule.id,
      method: 'PUT',
      body: { ...rule, startTimes: ['10:30'] },
    });
    expect(changed.status).toBe(200);
    const after = await sessions(op.jar, id);
    const ids = after.map((s) => s.id);
    expect(ids).toContain(s1!.id); // closed: kept
    expect(ids).toContain(s2!.id); // booked: kept
    expect(ids).not.toContain(s3!.id); // open, unbooked, no longer in the plan: removed
    expect(after.filter((s) => s.start.endsWith('T10:30'))).toHaveLength(
      futureStarts({ ...rule, startTimes: ['10:30'] }).length,
    );

    // deleting the plan removes its open future sessions; the others remain as stand-alone sessions
    expect((await call(deleteSchedule, op.jar, { id: created.schedule.id, method: 'DELETE' })).status).toBe(200);
    const remaining = await sessions(op.jar, id);
    expect(remaining.map((s) => [s.id, s.scheduleId]).sort()).toEqual(
      [
        [s1!.id, null],
        [s2!.id, null],
      ].sort(),
    );
  });

  it('keeps sessions another plan still produces when a plan changes or goes', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const rule = {
      validFrom: today(),
      validTo: addDays(today(), 10),
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      startTimes: ['09:00'],
    };
    const first = await (await schedule(op.jar, id, rule)).json();
    const second = await (await schedule(op.jar, id, { ...rule, startTimes: ['09:00', '15:00'] })).json();
    const shared = (await sessions(op.jar, id)).filter((s) => s.start.endsWith('T09:00'));
    expect(shared.every((s) => s.scheduleId === first.schedule.id)).toBe(true);
    await call(patchSession, op.jar, { id: shared[0]!.id, method: 'PATCH', body: { capacityCap: 7 } });

    // the first plan moves to 10:00: the 09:00 sessions stay (same ids, cap kept), now owned by the second plan
    await call(putSchedule, op.jar, { id: first.schedule.id, method: 'PUT', body: { ...rule, startTimes: ['10:00'] } });
    let after = await sessions(op.jar, id);
    const nine = after.filter((s) => s.start.endsWith('T09:00'));
    expect(nine.map((s) => s.id)).toEqual(shared.map((s) => s.id));
    expect(nine.every((s) => s.scheduleId === second.schedule.id)).toBe(true);
    expect(nine[0]).toMatchObject({ effectiveCap: 7 });

    // deleting the second plan removes only what no remaining plan produces
    await call(deleteSchedule, op.jar, { id: second.schedule.id, method: 'DELETE' });
    after = await sessions(op.jar, id);
    expect(after.some((s) => s.start.endsWith('T09:00') || s.start.endsWith('T15:00'))).toBe(false);
    expect(after.filter((s) => s.start.endsWith('T10:00')).every((s) => s.scheduleId === first.schedule.id)).toBe(true);
  });

  it('adds stand-alone sessions and closes, reopens and cancels them', async () => {
    const op = await provider();
    const id = await activity(op.jar, { sessionCapacity: 12 });
    const start = `${addDays(today(), 3)}T11:15`;
    const created = await call(postSession, op.jar, { id, body: { startsAt: start, capacityCap: 8 } });
    expect(created.status).toBe(201);
    const session = await created.json();
    expect(session).toMatchObject({ start, capacityCap: 8, effectiveCap: 8, status: 'OPEN', scheduleId: null });

    const duplicate = await call(postSession, op.jar, { id, body: { startsAt: start } });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ reason: 'SESSION_EXISTS' });
    for (const startsAt of [`${addDays(today(), -1)}T10:00`, `${addDays(horizon(), 1)}T10:00`]) {
      expect((await call(postSession, op.jar, { id, body: { startsAt } })).status).toBe(422);
    }

    const patch = (body: Record<string, unknown>) =>
      call(patchSession, op.jar, { id: session.id, method: 'PATCH', body });
    expect(await (await patch({ status: 'CLOSED' })).json()).toMatchObject({ status: 'CLOSED' });
    expect(await (await patch({ status: 'OPEN', capacityCap: null })).json()).toMatchObject({
      status: 'OPEN',
      effectiveCap: 12,
    });
    const booking = await bookOn(op.organizationId, id, session.id, 5);
    const tooSmall = await patch({ capacityCap: 4 });
    expect(tooSmall.status).toBe(409);
    expect(await tooSmall.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT', bookedSeats: 5 });
    const withBookings = await patch({ status: 'CANCELLED' });
    expect(await withBookings.json()).toMatchObject({ reason: 'SESSION_HAS_BOOKINGS' });
    await db().booking.update({
      where: { id: booking.id },
      data: { status: 'CANCELLED', cancelSource: 'PROVIDER_CANCELLED' },
    });
    await db().activitySession.update({ where: { id: session.id }, data: { bookedSeats: 0 } });
    expect((await patch({ status: 'CANCELLED' })).status).toBe(200);
    expect(await (await patch({ status: 'OPEN' })).json()).toMatchObject({ reason: 'SESSION_CANCELLED' });

    // a session that has started cannot be changed
    const past = await db().activitySession.create({
      data: {
        id: uuidv7(),
        organizationId: op.organizationId,
        activityId: id,
        startsAt: new Date(Date.now() - 3_600_000),
        endsAt: new Date(Date.now() - 60_000),
      },
    });
    const started = await call(patchSession, op.jar, { id: past.id, method: 'PATCH', body: { status: 'CLOSED' } });
    expect(await started.json()).toMatchObject({ reason: 'SESSION_STARTED' });

    const actions = (
      await db().auditLog.findMany({
        where: { organizationId: op.organizationId, targetId: session.id },
        orderBy: { occurredAt: 'asc' },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(['session.created', 'session.updated', 'session.updated', 'session.cancelled']);
  });

  it('moves future sessions when the duration changes and removes them when leaving session mode', async () => {
    const op = await provider();
    const id = await activity(op.jar, { durationMinutes: 60 });
    await schedule(op.jar, id, { validFrom: today(), weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['08:00'] });
    const patch = (body: Record<string, unknown>) => call(patchActivity, op.jar, { id, method: 'PATCH', body });
    expect((await patch({ durationMinutes: 120 })).status).toBe(200);
    const moved = await sessions(op.jar, id);
    expect(moved.every((s) => Date.parse(s.endsAt) - Date.parse(s.startsAt) === 120 * 60_000)).toBe(true);

    expect((await patch({ bookingMode: 'RENTAL' })).status).toBe(200); // still a draft
    expect(await db().activitySession.count({ where: { activityId: id } })).toBe(0);
    expect(await db().schedule.count({ where: { activityId: id } })).toBe(0);
    const refused = await schedule(op.jar, id, { validFrom: today(), weekdays: [1], startTimes: ['08:00'] });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'NOT_SESSION_MODE' });
  });

  it('validates plans and ranges', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const bad = await schedule(op.jar, id, {
      validFrom: '2026-02-30',
      validTo: '2020-01-01',
      weekdays: [0, 8],
      startTimes: ['25:00'],
    });
    expect(bad.status).toBe(422);
    const pointers = (await bad.json()).errors.map((e: { pointer: string }) => e.pointer);
    expect(pointers).toEqual(expect.arrayContaining(['/validFrom', '/weekdays/0', '/weekdays/1', '/startTimes/0']));
    const tooLong = await call(listSessions, op.jar, { id, query: `from=${today()}&to=${addDays(today(), 63)}` });
    expect(tooLong.status).toBe(422);
  });

  it('is provider-only, permission-gated and tenant-isolated', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const rule = { validFrom: today(), weekdays: [1], startTimes: ['08:00'] };

    const agency = await provider('AGENCY');
    const denied = await schedule(agency.jar, id, rule);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'KIND_REQUIRED' });

    const other = await provider();
    expect((await schedule(other.jar, id, rule)).status).toBe(404);
    const foreign = await call(listSessions, other.jar, { id, query: `from=${today()}&to=${today()}` });
    expect(foreign.status).toBe(404);

    const email = uniqueEmail();
    const added = await (
      await call(postMember, op.jar, { body: { name: 'Personel', email, role: 'reservationStaff' } })
    ).json();
    await setPassword(added.setPasswordLink.url);
    const staff = await signIn(email);
    expect((await schedule(staff, id, rule)).status).toBe(403);
    expect((await call(listSchedules, staff, { id })).status).toBe(200);
  });

  it('rolls forward idempotently and never duplicates sessions under concurrent plans', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const rule = { validFrom: today(), validTo: null, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['12:00'] };
    const results = await Promise.all([schedule(op.jar, id, rule), schedule(op.jar, id, rule)]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    const count = await db().activitySession.count({ where: { activityId: id } });
    expect(count).toBe(futureStarts(rule).length);
    await rollSessionsForward();
    expect(await db().activitySession.count({ where: { activityId: id } })).toBe(count);
  });
});
