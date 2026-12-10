import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as slots } from '@/app/api/v1/activities/[id]/availability/slots/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { GET as agencySlots } from '@/app/api/v1/providers/[providerId]/activities/[id]/availability/slots/route';
import { POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { db } from '@/infrastructure/database/client';
import { isoWeekday } from '@/modules/reservations';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot, type Jar } from './fixtures';

/**
 * Availability (FR-AVL-01/02, ADR-0015/0016): the day's start times (opening hours stepped by the duration) with the
 * resources still free for the whole booking — bookings of any activity on the pool and maintenance count.
 */
describe('availability', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Slot = { start: string; end: string; remaining: number; bookable: boolean; reason: string | null };
  const day = dayAhead(3);
  const at = (time: string) => `${day}T${time}`;
  /** Open 09:00–12:00 on `day`'s weekday only. */
  const morning = [{ weekday: isoWeekday(day), open: '09:00', close: '12:00' }];
  const read = async (jar: Jar, id: string, query = `date=${day}`) =>
    (await ok(await call(slots, jar, { id, query }))).data as Slot[];

  it('lists the day’s start times with the vehicles still free (5 ATVs, 3 taken at 10:00 → 2)', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 5, openingHours: morning });
    expect((await read(op.jar, a.activityId)).map((s) => [s.start, s.end, s.remaining, s.bookable])).toEqual([
      [at('09:00'), at('10:00'), 5, true],
      [at('10:00'), at('11:00'), 5, true],
      [at('11:00'), at('12:00'), 5, true],
    ]);
    // Closed weekdays have no times.
    expect(await read(op.jar, a.activityId, `date=${dayAhead(4)}`)).toEqual([]);

    await ok(await book(op.jar, slot(a.activityId, at('10:00'), 2)), 201);
    await ok(await agencyBook(agency.jar, op.organizationId, slot(a.activityId, at('10:00'), 1)), 201);
    expect((await read(op.jar, a.activityId)).map((s) => s.remaining)).toEqual([5, 2, 5]);
    await ok(
      await call(postUnavailability, op.jar, {
        body: { poolId: a.poolId, quantity: 1, startsAt: at('11:30'), endsAt: at('11:45'), reason: 'MAINTENANCE' },
      }),
      201,
    );
    expect((await read(op.jar, a.activityId)).map((s) => s.remaining)).toEqual([5, 2, 4]);

    const agencyView = (
      await ok(
        await call(agencySlots, agency.jar, {
          id: a.activityId,
          params: { providerId: op.organizationId },
          query: `date=${day}`,
        }),
      )
    ).data as Slot[];
    expect(agencyView.map((s) => s.remaining)).toEqual([5, 2, 4]);
  });

  it('marks full, closed-for-sale and too-far times, and drops past ones for agencies', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 2, openingHours: morning });
    await ok(await book(op.jar, slot(a.activityId, at('09:00'), 2)), 201);
    expect((await read(op.jar, a.activityId))[0]).toMatchObject({ remaining: 0, bookable: false, reason: 'FULL' });

    const past = dayAhead(-7);
    const pastSlots = await read(op.jar, a.activityId, `date=${past}`);
    expect(pastSlots.every((s) => s.reason === 'CUTOFF_PASSED')).toBe(true);
    const agencyPast = await call(agencySlots, agency.jar, {
      id: a.activityId,
      params: { providerId: op.organizationId },
      query: `date=${past}`,
    });
    expect((await ok(agencyPast)).data).toEqual([]);

    const far = dayAhead(98); // same weekday as `day`, beyond the 90-day horizon
    expect((await read(op.jar, a.activityId, `date=${far}`)).every((s) => s.reason === 'BEYOND_HORIZON')).toBe(true);

    await ok(await call(postStatus, op.jar, { id: a.activityId, body: { status: 'DRAFT' } }));
    expect((await read(op.jar, a.activityId)).every((s) => s.reason === 'NOT_ACTIVE')).toBe(true);
    // Agencies only see activities on sale.
    const draft = await call(agencySlots, agency.jar, {
      id: a.activityId,
      params: { providerId: op.organizationId },
      query: `date=${day}`,
    });
    expect(draft.status).toBe(404);
  });

  it('counts an edited booking’s own vehicles as free, only for bookings the caller can see', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const rival = await organization();
    const a = await activity(op.jar, { units: 5, openingHours: morning });
    const own = await ok(await book(op.jar, slot(a.activityId, at('10:00'), 2)), 201);
    const requested = await ok(
      await agencyBook(agency.jar, op.organizationId, slot(a.activityId, at('10:00'), 3)),
      201,
    );
    const editing = (jar: Jar, bookingId: string, providerId?: string) =>
      providerId
        ? call(agencySlots, jar, {
            id: a.activityId,
            params: { providerId },
            query: `date=${day}&bookingId=${bookingId}`,
          })
        : call(slots, jar, { id: a.activityId, query: `date=${day}&bookingId=${bookingId}` });
    expect(((await ok(await editing(op.jar, own.id))).data as Slot[])[1]!.remaining).toBe(2);
    expect(((await ok(await editing(agency.jar, requested.id, op.organizationId))).data as Slot[])[1]!.remaining).toBe(
      3,
    );
    expect((await editing(agency.jar, own.id, op.organizationId)).status).toBe(404);
    expect((await editing(rival.jar, own.id)).status).toBe(404);
  });

  it('is tenant-isolated and validates the date', async () => {
    const op = await organization();
    const rival = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { openingHours: morning });
    expect((await call(slots, rival.jar, { id: a.activityId, query: `date=${day}` })).status).toBe(404);
    expect((await call(slots, agency.jar, { id: a.activityId, query: `date=${day}` })).status).toBe(403);
    expect((await call(slots, op.jar, { id: a.activityId, query: 'date=2027-02-31' })).status).toBe(422);
    expect((await call(slots, op.jar, { id: a.activityId, query: 'date=tomorrow' })).status).toBe(422);
  });
});
