import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postSchedule } from '@/app/api/v1/activities/[id]/schedules/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { GET as getAttention } from '@/app/api/v1/bookings/attention/route';
import { GET as getParties } from '@/app/api/v1/bookings/parties/route';
import { GET as searchBookings } from '@/app/api/v1/bookings/search/route';
import { GET as listBookings, POST as postBooking } from '@/app/api/v1/bookings/route';
import { GET as getDashboard } from '@/app/api/v1/dashboard/route';
import { POST as postAgencyBooking } from '@/app/api/v1/providers/[providerId]/bookings/route';
import { db } from '@/infrastructure/database/client';
import { addDays } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { utcToWallTime } from '@/shared/zoned-time';
import { call, createOrganization, verifiedUser } from './api-client';
import { BASE_URL, restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-010: start page summaries and booking list filters. */
describe('dashboards and booking filters', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const ok = async (response: Response, status = 200) => {
    if (response.status !== status) throw new Error(`${response.status}: ${await response.text()}`);
    return response.json();
  };
  const org = async (kind: 'PROVIDER' | 'AGENCY', name: string) => {
    const user = await verifiedUser();
    const { organizationId } = await createOrganization(user, { kind, name: `${name} ${Math.random()}` });
    return { ...user, organizationId };
  };
  const today = () => utcToWallTime(new Date(), TIME_ZONE).slice(0, 10);
  const tomorrow = addDays(today(), 1);

  async function balloon(jar: Jar) {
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
        body: { durationMinutes: 60, sessionCapacity: 10, maxParticipantsPerBooking: 10 },
      }),
    );
    await ok(await call(postStatus, jar, { id, body: { status: 'ACTIVE' } }));
    await ok(
      await call(postSchedule, jar, {
        id,
        body: { validFrom: tomorrow, validTo: tomorrow, weekdays: [1, 2, 3, 4, 5, 6, 7], startTimes: ['09:00'] },
      }),
      201,
    );
    const session = await db().activitySession.findFirstOrThrow({ where: { activityId: id } });
    return { activityId: id as string, sessionId: session.id };
  }
  const slot = (a: { activityId: string; sessionId: string }, people: number, guest: string) => ({
    activityId: a.activityId,
    sessionId: a.sessionId,
    lines: [{ categoryCode: 'ADULT', quantity: people }],
    leadGuestName: guest,
    leadGuestPhone: '+90 555 000 00 00',
  });

  it('summarizes today for providers and the coming week for agencies; filters lists by party and text', async () => {
    const op = await org('PROVIDER', 'Balon Org');
    const agency = await org('AGENCY', 'Acente A');
    const other = await org('AGENCY', 'Acente B');
    const a = await balloon(op.jar);
    const requested = await ok(
      await postAgencyBooking(
        new Request(`${BASE_URL}/api/v1/providers/${op.organizationId}/bookings`, {
          method: 'POST',
          headers: { cookie: agency.jar.header(), origin: BASE_URL, 'content-type': 'application/json' },
          body: JSON.stringify(slot(a, 2, 'Ayşe Yılmaz')),
        }),
        { params: Promise.resolve({ providerId: op.organizationId }) },
      ),
      201,
    );
    const direct = await ok(
      await call(postBooking, op.jar, { body: { ...slot(a, 3, 'Mehmet Demir'), unitPriceMinor: 100_000 } }),
      201,
    );
    // Move the session and its bookings to later today (shortly after now).
    const start = new Date(Date.now() + 60_000);
    const end = new Date(start.getTime() + 3_600_000);
    await db().activitySession.update({ where: { id: a.sessionId }, data: { startsAt: start, endsAt: end } });
    await db().booking.updateMany({ where: { sessionId: a.sessionId }, data: { startsAt: start, endsAt: end } });
    const startDay = utcToWallTime(start, TIME_ZONE).slice(0, 10);

    const board = await ok(await call(getDashboard, op.jar));
    expect(board).toMatchObject({ kind: 'PROVIDER', pendingDecisions: 1 });
    if (startDay === board.today) {
      expect(board).toMatchObject({ todayBookings: 2, todayPeople: 5, todayRevenueMinor: 300_000 });
      expect(board.sessions).toEqual([
        expect.objectContaining({ id: a.sessionId, activityName: 'Balon', capacity: 10, booked: 5 }),
      ]);
      expect(board.next.map((b: { id: string }) => b.id).sort()).toEqual([requested.id, direct.id].sort());
      expect(board.week[0]).toMatchObject({ bookings: 2, people: 5 });
    }

    const agencyBoard = await ok(await call(getDashboard, agency.jar));
    expect(agencyBoard).toMatchObject({ kind: 'AGENCY', upcomingBookings: 1, waiting: 1 });
    expect(agencyBoard.next[0]).toMatchObject({ id: requested.id, providerName: expect.stringContaining('Balon Org') });
    expect(await ok(await call(getDashboard, other.jar))).toMatchObject({ upcomingBookings: 0, waiting: 0, next: [] });

    // Top bar: quick search (any date) and the bell.
    const found = async (jar: Jar, q: string) =>
      (await ok(await call(searchBookings, jar, { query: `q=${encodeURIComponent(q)}` }))).data.map(
        (b: { id: string }) => b.id,
      );
    expect(await found(op.jar, 'ayşe')).toEqual([requested.id]);
    // Booking numbers (ADR-0015): exact match, `#` allowed; another organization's or agency's number finds nothing.
    expect(await found(op.jar, String(direct.number))).toEqual([direct.id]);
    expect(await found(op.jar, `#${requested.number}`)).toEqual([requested.id]);
    expect(await found(agency.jar, String(direct.number))).toEqual([]);
    expect(await found(agency.jar, String(requested.number))).toEqual([requested.id]);
    expect(await found(other.jar, String(direct.number))).toEqual([]);
    expect(await found(other.jar, String(requested.number))).toEqual([]);
    const rival = await org('PROVIDER', 'Rakip Org');
    expect(await found(rival.jar, String(direct.number))).toEqual([]);
    expect(
      (await ok(await call(listBookings, rival.jar, { query: `from=${startDay}&to=${startDay}&q=${direct.number}` })))
        .data,
    ).toEqual([]);
    expect(await found(agency.jar, 'mehmet')).toEqual([]);
    expect((await call(searchBookings, op.jar, { query: 'q=a' })).status).toBe(422);
    const bell = await ok(await call(getAttention, op.jar));
    expect(bell).toMatchObject({ count: 1, items: [expect.objectContaining({ id: requested.id })] });
    expect(await ok(await call(getAttention, agency.jar))).toMatchObject({ count: 1 });
    expect(await ok(await call(getAttention, other.jar))).toEqual({ count: 0, items: [] });

    const range = `from=${startDay}&to=${startDay}`;
    const ids = async (jar: Jar, query: string) =>
      (await ok(await call(listBookings, jar, { query: `${range}&${query}` }))).data.map((b: { id: string }) => b.id);
    expect(await ids(op.jar, `partyId=${agency.organizationId}`)).toEqual([requested.id]);
    expect(await ids(op.jar, 'partyId=direct')).toEqual([direct.id]);
    expect(await ids(op.jar, 'q=ayşe')).toEqual([requested.id]);
    expect(await ids(op.jar, `q=${direct.number}`)).toEqual([direct.id]);
    expect(await ids(agency.jar, `q=${direct.number}`)).toEqual([]);
    expect(await ids(agency.jar, `partyId=${op.organizationId}`)).toEqual([requested.id]);
    expect(await ids(agency.jar, 'q=mehmet')).toEqual([]); // the provider's direct booking is not the agency's
    await db().booking.update({
      where: { id: direct.id },
      data: { status: 'CANCELLED', cancelSource: 'PROVIDER_CANCELLED' },
    });
    expect(await ids(op.jar, 'activeOnly=true')).toEqual([requested.id]);
    expect(await ids(op.jar, 'status=CANCELLED&activeOnly=true')).toEqual([direct.id]); // an explicit status wins

    expect((await ok(await call(getParties, op.jar))).data).toEqual([
      { id: agency.organizationId, name: expect.stringContaining('Acente A') },
    ]);
    expect((await ok(await call(getParties, agency.jar))).data).toEqual([
      { id: op.organizationId, name: expect.stringContaining('Balon Org') },
    ]);
  });
});
