import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as slots } from '@/app/api/v1/activities/[id]/availability/slots/route';
import { PUT as putRequirements } from '@/app/api/v1/activities/[id]/resource-requirements/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { GET as getBooking } from '@/app/api/v1/bookings/[id]/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { GET as agencySlots } from '@/app/api/v1/providers/[providerId]/activities/[id]/availability/slots/route';
import { POST as postAgencyBooking } from '@/app/api/v1/providers/[providerId]/bookings/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { db } from '@/infrastructure/database/client';
import { addDays, isoWeekday } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, restoreAuth, useTestAuth } from './auth-helpers';

/** ADR-0015: one activity model — resources × fixed duration at the day's start times — and plain booking numbers. */
describe('simple activities', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  type Slot = { start: string; end: string; remaining: number | null; bookable: boolean; reason: string | null };
  const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const day = addDays(today(), 3);
  const org = async (kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') => {
    const user = await verifiedUser();
    return { ...user, ...(await createOrganization(user, { kind })) };
  };
  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };

  /** An ATV tour: `atvs` vehicles, 60 minutes, open 09:00–12:00 on `day`'s weekday only. */
  async function atvTour(jar: Jar, atvs: number) {
    const created = await ok(await call(postActivity, jar, { body: { type: 'ATV', name: 'ATV Turu' } }), 201);
    expect(created).toMatchObject({
      bookingMode: 'RENTAL',
      bookingUnit: 'RESOURCE',
      durationMinutes: 60,
      openingHours: expect.arrayContaining([{ weekday: 1, open: '09:00', close: '18:00' }]),
    });
    const id = created.id as string;
    await ok(
      await call(patchActivity, jar, {
        id,
        method: 'PATCH',
        body: { durationMinutes: 60, openingHours: [{ weekday: isoWeekday(day), open: '09:00', close: '12:00' }] },
      }),
    );
    const poolId = (
      await ok(await call(postPool, jar, { body: { name: `ATV ${Math.random()}`, kind: 'ATV', quantity: atvs } }), 201)
    ).id as string;
    await ok(
      await call(putRequirements, jar, {
        id,
        method: 'PUT',
        body: { requirements: [{ poolId, mode: 'PER_UNIT', quantity: 1 }] },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    return id;
  }

  const booking = (activityId: string, start: string, units: number, guest = 'Ali Veli') => ({
    activityId,
    start: `${day}T${start}`,
    end: `${day}T${String(Number(start.slice(0, 2)) + 1).padStart(2, '0')}:00`,
    units,
    participants: units * 2,
    leadGuestName: guest,
    leadGuestPhone: '+90 555 000 00 00',
  });

  it('keeps the duration fixed: it is also the rental minimum, maximum and step', async () => {
    const op = await org();
    const { id } = await ok(await call(postActivity, op.jar, { body: { type: 'ATV', name: 'Kısa tur' } }), 201);
    const updated = await ok(await call(patchActivity, op.jar, { id, method: 'PATCH', body: { durationMinutes: 90 } }));
    expect(updated.activity).toMatchObject({
      durationMinutes: 90,
      rentalMinMinutes: 90,
      rentalMaxMinutes: 90,
      rentalStepMinutes: 90,
    });
    const tooLong = await call(patchActivity, op.jar, { id, method: 'PATCH', body: { durationMinutes: 1500 } });
    expect(tooLong.status).toBe(422);
  });

  it('lists the day’s start times with the vehicles still free, for staff and agencies', async () => {
    const op = await org();
    const agency = await org('AGENCY');
    const rival = await org();
    const id = await atvTour(op.jar, 5);
    const read = async () => (await ok(await call(slots, op.jar, { id, query: `date=${day}` }))).data as Slot[];

    expect((await read()).map((s) => [s.start.slice(11), s.end.slice(11), s.remaining])).toEqual([
      ['09:00', '10:00', 5],
      ['10:00', '11:00', 5],
      ['11:00', '12:00', 5],
    ]);

    // 3 of the 5 ATVs taken at 10:00 (two bookings) → 2 left at 10:00 only.
    const staffBooking = await ok(
      await call(postBooking, op.jar, { body: { ...booking(id, '10:00', 2), unitPriceMinor: 90_000 } }),
      201,
    );
    const agencyBooking = await ok(
      await postAgencyBooking(
        new Request(`${BASE_URL}/api/v1/providers/${op.organizationId}/bookings`, {
          method: 'POST',
          headers: { cookie: agency.jar.header(), origin: BASE_URL, 'content-type': 'application/json' },
          body: JSON.stringify(booking(id, '10:00', 1, 'Ayşe')),
        }),
        { params: Promise.resolve({ providerId: op.organizationId }) },
      ),
      201,
    );
    expect((await read()).map((s) => s.remaining)).toEqual([5, 2, 5]);

    const tooMany = await call(postBooking, op.jar, {
      body: { ...booking(id, '10:00', 3), unitPriceMinor: 90_000 },
    });
    expect(tooMany.status).toBe(409);
    await ok(await call(postBooking, op.jar, { body: { ...booking(id, '10:00', 2), unitPriceMinor: 90_000 } }), 201);
    expect((await read())[1]).toMatchObject({ remaining: 0, bookable: false, reason: 'FULL' });

    // Editing a booking: its own vehicles count as free; only bookings the caller can see may be named.
    const editing = async (jar: Jar, bookingId: string, providerId?: string) =>
      providerId
        ? call(agencySlots, jar, { id, params: { providerId }, query: `date=${day}&bookingId=${bookingId}` })
        : call(slots, jar, { id, query: `date=${day}&bookingId=${bookingId}` });
    expect(((await ok(await editing(op.jar, staffBooking.id))).data as Slot[])[1]!.remaining).toBe(2);
    expect(
      ((await ok(await editing(agency.jar, agencyBooking.id, op.organizationId))).data as Slot[])[1]!.remaining,
    ).toBe(1);
    expect((await editing(agency.jar, staffBooking.id, op.organizationId)).status).toBe(404);
    expect((await editing(rival.jar, staffBooking.id)).status).toBe(404);
    // Not a calendar date.
    expect((await call(slots, op.jar, { id, query: 'date=2027-02-31' })).status).toBe(422);

    // A start that is not on the day's grid is refused.
    const offGrid = await call(postBooking, op.jar, {
      body: { ...booking(id, '09:00', 1), start: `${day}T09:30`, end: `${day}T10:30`, unitPriceMinor: 1 },
    });
    expect(offGrid.status).toBe(422);

    const agencyView = (
      await ok(
        await call(agencySlots, agency.jar, { id, params: { providerId: op.organizationId }, query: `date=${day}` }),
      )
    ).data as Slot[];
    expect(agencyView.map((s) => s.remaining)).toEqual([5, 0, 5]);

    // Another provider cannot read this activity's times.
    expect((await call(slots, rival.jar, { id, query: `date=${day}` })).status).toBe(404);
    // Days in the past show no bookable time.
    const past = (await ok(await call(slots, op.jar, { id, query: `date=${addDays(today(), -7)}` }))).data as Slot[];
    expect(past.every((s) => !s.bookable)).toBe(true);
  });

  it('numbers bookings in sequence and shows them only to their provider and agency', async () => {
    const op = await org();
    const agency = await org('AGENCY');
    const otherAgency = await org('AGENCY');
    const rival = await org();
    const id = await atvTour(op.jar, 4);
    const first = await ok(
      await call(postBooking, op.jar, { body: { ...booking(id, '09:00', 1), unitPriceMinor: 90_000 } }),
      201,
    );
    const second = await ok(
      await call(postBooking, op.jar, { body: { ...booking(id, '11:00', 1), unitPriceMinor: 90_000 } }),
      201,
    );
    expect(Number.isInteger(first.number) && first.number >= 1001).toBe(true);
    expect(second.number).toBeGreaterThan(first.number);

    expect((await call(getBooking, op.jar, { id: first.id })).status).toBe(200);
    for (const stranger of [agency, otherAgency, rival]) {
      expect((await call(getBooking, stranger.jar, { id: first.id })).status).toBe(404);
    }
  });
});
