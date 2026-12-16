import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getSlots } from '@/app/api/v1/activities/[id]/availability/slots/route';
import { PUT as putActivityPool } from '@/app/api/v1/activities/[id]/pool/route';
import { GET as getActivity, PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postActivityStatus } from '@/app/api/v1/activities/[id]/status/route';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { POST as postChangeApprove } from '@/app/api/v1/bookings/[id]/change/approve/route';
import { POST as postChangeReject } from '@/app/api/v1/bookings/[id]/change/reject/route';
import { POST as postChangeWithdraw } from '@/app/api/v1/bookings/[id]/change/withdraw/route';
import { POST as postComplete } from '@/app/api/v1/bookings/[id]/complete/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { GET as getHistory } from '@/app/api/v1/bookings/[id]/history/route';
import { POST as postNoShow } from '@/app/api/v1/bookings/[id]/no-show/route';
import { POST as postQuoteChange } from '@/app/api/v1/bookings/[id]/quote-change/route';
import { POST as postReject } from '@/app/api/v1/bookings/[id]/reject/route';
import { GET as getBooking, PATCH as patchBooking } from '@/app/api/v1/bookings/[id]/route';
import { POST as postQuote } from '@/app/api/v1/bookings/quote/route';
import { POST as postBooking } from '@/app/api/v1/bookings/route';
import { POST as postSetPasswordLink } from '@/app/api/v1/members/[id]/set-password-link/route';
import { DELETE as deleteMember, PATCH as patchMember } from '@/app/api/v1/members/[id]/route';
import { GET as listMembers } from '@/app/api/v1/members/route';
import { GET as getOffer } from '@/app/api/v1/providers/[providerId]/activities/[id]/route';
import { GET as getOfferSlots } from '@/app/api/v1/providers/[providerId]/activities/[id]/availability/slots/route';
import { GET as getPool, PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { GET as getUnits, POST as postUnit } from '@/app/api/v1/resource-pools/[id]/units/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { DELETE as deleteUnavailability } from '@/app/api/v1/resource-unavailabilities/[id]/route';
import { POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { PATCH as patchUnit } from '@/app/api/v1/resource-units/[id]/route';
import { db } from '@/infrastructure/database/client';
import { call, type Handler } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot } from './fixtures';

/**
 * Tenant isolation sweep (SPR-013-T006, ASVS 4.2.1 / OWASP API1): a member of one organization uses the IDs of another
 * organization's activities, pools, units, unavailability windows, bookings and members on every endpoint that takes
 * one. Each must answer 404 (invisible, SECURITY.md §2) and change nothing. Agencies are checked the same way against
 * another agency's bookings and a provider's activity that is not on sale.
 */
describe('tenant isolation', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Case = [name: string, handler: Handler, init: Parameters<typeof call>[2]];

  async function expectInvisible(jar: Parameters<typeof call>[1], cases: Case[]) {
    const answers = await Promise.all(
      cases.map(async ([name, handler, init]) => {
        const response = await call(handler, jar, init);
        return { name, status: response.status };
      }),
    );
    expect(answers.filter((a) => a.status !== 404)).toEqual([]);
  }

  it("hides another provider's resources on every endpoint that takes their ID", async () => {
    const a = await organization();
    const b = await organization();
    const own = await activity(a.jar, { units: 3 });
    const theirs = await activity(b.jar, { units: 3, name: 'B ATV' });
    const tracked = await ok(
      await call(postPool, b.jar, { body: { name: 'B buggy', kind: 'Buggy', quantity: 0, tracksUnits: true } }),
      201,
    );
    const unit = await ok(await call(postUnit, b.jar, { id: tracked.id, body: { code: 'B-1' } }), 201);
    const day = dayAhead(3);
    const window = await ok(
      await call(postUnavailability, b.jar, {
        body: {
          poolId: theirs.poolId,
          quantity: 1,
          startsAt: `${dayAhead(20)}T09:00`,
          endsAt: `${dayAhead(20)}T10:00`,
          reason: 'MAINTENANCE',
        },
      }),
      201,
    );
    const booking = await ok(await book(b.jar, slot(theirs.activityId, `${day}T10:00`)), 201);
    const members = await ok(await call(listMembers, b.jar));
    const memberId = members.data[0].memberId as string;
    const before = await db().booking.findUniqueOrThrow({ where: { id: booking.id } });

    const id = booking.id as string;
    await expectInvisible(a.jar, [
      ['GET activity', getActivity, { id: theirs.activityId }],
      ['PATCH activity', patchActivity, { id: theirs.activityId, method: 'PATCH', body: { name: 'Taken' } }],
      ['GET slots', getSlots, { id: theirs.activityId, query: `date=${day}` }],
      ['PUT activity pool', putActivityPool, { id: theirs.activityId, method: 'PUT', body: { poolId: null } }],
      ['POST activity status', postActivityStatus, { id: theirs.activityId, body: { status: 'DRAFT' } }],
      // Their pool on my activity: a cross-tenant reference, not only a cross-tenant ID.
      [
        'PUT my activity → their pool',
        putActivityPool,
        { id: own.activityId, method: 'PUT', body: { poolId: theirs.poolId } },
      ],
      ['GET pool', getPool, { id: theirs.poolId }],
      ['PATCH pool', patchPool, { id: theirs.poolId, method: 'PATCH', body: { name: 'Taken' } }],
      ['GET units', getUnits, { id: tracked.id }],
      ['POST unit', postUnit, { id: tracked.id, body: { code: 'X-1' } }],
      ['PATCH unit', patchUnit, { id: unit.id, method: 'PATCH', body: { status: 'RETIRED' } }],
      [
        'POST unavailability on their pool',
        postUnavailability,
        {
          body: {
            poolId: theirs.poolId,
            quantity: 1,
            startsAt: `${dayAhead(21)}T09:00`,
            endsAt: `${dayAhead(21)}T10:00`,
            reason: 'OTHER',
          },
        },
      ],
      ['DELETE unavailability', deleteUnavailability, { id: window.id, method: 'DELETE' }],
      [
        'POST booking on their activity',
        postBooking,
        { body: { ...slot(theirs.activityId, `${day}T11:00`), unitPriceMinor: 1000 } },
      ],
      [
        'POST quote on their activity',
        postQuote,
        { body: { activityId: theirs.activityId, start: `${day}T11:00`, units: 1 } },
      ],
      ['GET booking', getBooking, { id }],
      ['PATCH booking', patchBooking, { id, method: 'PATCH', body: { leadGuestName: 'Taken' } }],
      ['GET history', getHistory, { id }],
      ['POST cancel', postCancel, { id, body: { reason: 'Taken over' } }],
      ['POST confirm', postConfirm, { id, body: { unitPriceMinor: 1000 } }],
      ['POST reject', postReject, { id, body: { reason: 'Taken over' } }],
      ['POST complete', postComplete, { id, body: {} }],
      ['POST no-show', postNoShow, { id, body: {} }],
      ['POST quote-change', postQuoteChange, { id, body: { units: 2 } }],
      ['POST change approve', postChangeApprove, { id, body: {} }],
      ['POST change reject', postChangeReject, { id, body: { reason: 'Taken over' } }],
      ['PATCH member', patchMember, { id: memberId, method: 'PATCH', body: { role: 'salesStaff' } }],
      ['DELETE member', deleteMember, { id: memberId, method: 'DELETE' }],
      ['POST set-password link', postSetPasswordLink, { id: memberId, body: {} }],
    ]);

    // Nothing changed on their side.
    expect(await db().booking.findUniqueOrThrow({ where: { id } })).toEqual(before);
    expect(await db().member.count({ where: { organizationId: b.organizationId } })).toBe(1);
    expect(await db().resourceUnavailability.count({ where: { id: window.id } })).toBe(1);
    expect(await db().resourceUnit.findUniqueOrThrow({ where: { id: unit.id } })).toMatchObject({ status: 'ACTIVE' });
    const activityAfter = await db().activity.findUniqueOrThrow({ where: { id: theirs.activityId } });
    expect(activityAfter).toMatchObject({ name: 'B ATV', status: 'ACTIVE' });
    expect(await db().activityPool.findUnique({ where: { activityId: own.activityId } })).toMatchObject({
      poolId: own.poolId,
    });
  });

  it("hides another agency's bookings and a provider's activities that are not on sale", async () => {
    const provider = await organization();
    const offered = await activity(provider.jar, { units: 4 });
    const draft = await activity(provider.jar, { units: 2, activate: false, name: 'Taslak' });
    const agency = await organization('AGENCY');
    const other = await organization('AGENCY');
    const day = dayAhead(4);
    const request = await ok(
      await agencyBook(agency.jar, provider.organizationId, slot(offered.activityId, `${day}T09:00`)),
      201,
    );
    const id = request.id as string;
    const before = await db().booking.findUniqueOrThrow({ where: { id } });

    await expectInvisible(other.jar, [
      ['GET booking', getBooking, { id }],
      ['PATCH booking', patchBooking, { id, method: 'PATCH', body: { leadGuestName: 'Taken' } }],
      ['GET history', getHistory, { id }],
      ['POST cancel', postCancel, { id, body: { reason: 'Taken over' } }],
      ['POST quote-change', postQuoteChange, { id, body: { units: 2 } }],
      ['POST change withdraw', postChangeWithdraw, { id, body: {} }],
      ['GET draft offer', getOffer, { params: { providerId: provider.organizationId, id: draft.activityId } }],
      [
        'GET draft offer slots',
        getOfferSlots,
        { params: { providerId: provider.organizationId, id: draft.activityId }, query: `date=${day}` },
      ],
      // A provider's activity under another provider's ID.
      [
        'GET offer under wrong provider',
        getOffer,
        { params: { providerId: agency.organizationId, id: offered.activityId } },
      ],
    ]);
    expect(await db().booking.findUniqueOrThrow({ where: { id } })).toEqual(before);
  });
});
