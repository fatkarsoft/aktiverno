import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as agencySlots } from '@/app/api/v1/providers/[providerId]/activities/[id]/availability/slots/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { PUT as putSettings } from '@/app/api/v1/booking-settings/route';
import { POST as postCancel } from '@/app/api/v1/bookings/[id]/cancel/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { POST as postReject } from '@/app/api/v1/bookings/[id]/reject/route';
import { GET as getBooking } from '@/app/api/v1/bookings/[id]/route';
import { GET as listBookings } from '@/app/api/v1/bookings/route';
import { GET as getOffer } from '@/app/api/v1/providers/[providerId]/activities/[id]/route';
import { GET as listOffers } from '@/app/api/v1/providers/[providerId]/activities/route';
import { POST as postAgencyQuote } from '@/app/api/v1/providers/[providerId]/bookings/quote/route';
import { GET as listProviders } from '@/app/api/v1/providers/route';
import { db } from '@/infrastructure/database/client';
import { expireHeldBookings } from '@/modules/reservations';
import { TIME_ZONE } from '@/shared/locale';
import { wallTimeToUtc } from '@/shared/zoned-time';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot as slotOf } from './fixtures';

/** SPR-007: agencies browse every active provider, request bookings (PENDING, capacity held), providers decide. */
describe('agency bookings', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const day = dayAhead(5);
  const at = (time: string) => `${day}T${time}`;
  const org = organization;
  const request = agencyBook;
  /** Resources held at 09:00 on `day` (bookings, not released). */
  const heldAtNine = async (poolId: string) => {
    const instant = wallTimeToUtc(at('09:00'), TIME_ZONE)!;
    return (
      (
        await db().resourceAllocation.aggregate({
          where: { poolId, releasedAt: null, startsAt: { lte: instant }, endsAt: { gt: instant } },
          _sum: { quantity: true },
        })
      )._sum.quantity ?? 0
    );
  };

  it('shows agencies every active provider and only activities on sale', async () => {
    const op = await org('PROVIDER');
    const suspended = await org('PROVIDER');
    await db().organizationProfile.update({
      where: { organizationId: suspended.organizationId },
      data: { status: 'SUSPENDED' },
    });
    const agency = await org('AGENCY');
    const otherAgency = await org('AGENCY');
    const a = await activity(op.jar, { name: 'Balon' });
    const { id: draftId } = await ok(await call(postActivity, op.jar, { body: { type: 'ATV', name: 'Taslak' } }), 201);

    const providers = (await ok(await call(listProviders, agency.jar))).data.map((p: { id: string }) => p.id);
    expect(providers).toContain(op.organizationId);
    expect(providers).not.toContain(suspended.organizationId);
    expect(providers).not.toContain(otherAgency.organizationId);
    expect((await call(listProviders, op.jar)).status).toBe(403); // providers do not browse providers

    const offers = await ok(await call(listOffers, agency.jar, { params: { providerId: op.organizationId } }));
    expect(offers.activities.map((x: { id: string }) => x.id)).toEqual([a.activityId]);
    expect(offers.activities[0]).toMatchObject({ name: 'Balon', durationMinutes: 60 });
    expect(offers.activities[0]).not.toHaveProperty('poolId'); // resources stay with the provider
    expect(offers.activities[0]).not.toHaveProperty('todayPrices'); // agencies see no prices (ADR-0014)
    const params = (id: string, providerId = op.organizationId) => ({ id, params: { providerId } });
    expect((await call(getOffer, agency.jar, params(draftId))).status).toBe(404);
    expect((await call(getOffer, agency.jar, params(a.activityId, suspended.organizationId))).status).toBe(404);
    expect((await call(getOffer, agency.jar, params(a.activityId, agency.organizationId))).status).toBe(404);
    expect((await call(listOffers, agency.jar, { params: { providerId: 'nope' } })).status).toBe(404);
  });

  it('books PENDING with a hold, keeps bookings private, and lets the provider confirm', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const otherAgency = await org('AGENCY');
    const a = await activity(op.jar, { units: 10 });
    const slot = slotOf(a.activityId, at('09:00'), 4, 6);

    const quote = await ok(
      await call(postAgencyQuote, agency.jar, {
        body: { activityId: a.activityId, start: at('09:00'), units: 4 },
        params: { providerId: op.organizationId },
      }),
    );
    expect(quote).toEqual({ start: at('09:00'), end: at('10:00'), units: 4 });
    expect(quote).not.toHaveProperty('listTotalMinor');
    for (const price of [{ totalMinor: 1 }, { unitPriceMinor: 1 }]) {
      expect(
        (await request(agency.jar, op.organizationId, { ...slot, ...price })).status,
        'agencies send no price',
      ).toBe(422);
    }

    const before = Date.now();
    const created = await ok(
      await request(agency.jar, op.organizationId, { ...slot, agencyReference: 'GT-1' }, 'k1'),
      201,
    );
    expect(created).toMatchObject({
      status: 'PENDING',
      providerId: op.organizationId,
      agencyId: agency.organizationId,
      agencyReference: 'GT-1',
      unitPriceMinor: null,
      totalMinor: null, // priced by the provider when confirming (ADR-0014)
    });
    const hold = (await db().booking.findUniqueOrThrow({ where: { id: created.id } })).holdExpiresAt!.getTime();
    expect(hold - before).toBeGreaterThan(23.9 * 3_600_000);
    expect(hold - before).toBeLessThanOrEqual(24 * 3_600_000 + 5_000);
    expect(await heldAtNine(a.poolId)).toBe(4); // capacity is held while pending
    const availability = await ok(
      await call(agencySlots, agency.jar, {
        id: a.activityId,
        params: { providerId: op.organizationId },
        query: `date=${day}`,
      }),
    );
    expect(availability.data[0]).toMatchObject({ start: at('09:00'), remaining: 6, bookable: true });

    // Idempotent per agency: the same key replays for this agency and is independent for another one.
    expect(
      (await ok(await request(agency.jar, op.organizationId, { ...slot, agencyReference: 'GT-1' }, 'k1'))).id,
    ).toBe(created.id);
    const other = await ok(await request(otherAgency.jar, op.organizationId, { ...slot }, 'k1'), 201);
    expect(other.id).not.toBe(created.id);

    // Each agency sees only its own bookings; the provider sees both, with the agency's name.
    const mine = await ok(await call(listBookings, agency.jar, { query: `from=${day}&to=${day}` }));
    expect(mine.data.map((b: { id: string }) => b.id)).toEqual([created.id]);
    expect((await call(getBooking, otherAgency.jar, { id: created.id })).status).toBe(404);
    const all = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}&status=PENDING` }));
    expect(all.data).toHaveLength(2);
    expect(all.data.find((b: { id: string }) => b.id === created.id)).toMatchObject({
      agencyId: agency.organizationId,
      agencyName: expect.stringMatching(/^Org /),
    });

    // Agencies cannot decide; the provider confirms once, at the price it enters for this agency.
    expect((await call(postConfirm, agency.jar, { id: created.id, body: { unitPriceMinor: 1 } })).status).toBe(403);
    const noPrice = await call(postConfirm, op.jar, { id: created.id, body: {} });
    expect(noPrice.status).toBe(422);
    expect(await noPrice.json()).toMatchObject({ reason: 'PRICE_REQUIRED' });
    expect((await ok(await call(getBooking, op.jar, { id: created.id }))).status).toBe('PENDING');
    const confirmed = await ok(await call(postConfirm, op.jar, { id: created.id, body: { unitPriceMinor: 180_000 } }));
    expect(confirmed).toMatchObject({
      status: 'CONFIRMED',
      holdExpiresAt: null,
      unitPriceMinor: 180_000,
      totalMinor: 720_000, // 4 ATVs × 1.800 TL
    });
    expect((await call(postConfirm, op.jar, { id: created.id, body: { unitPriceMinor: 1 } })).status).toBe(409);
    // the agency sees the price once confirmed
    expect(await ok(await call(getBooking, agency.jar, { id: created.id }))).toMatchObject({
      status: 'CONFIRMED',
      totalMinor: 720_000,
    });
    const audit = await db().auditLog.findMany({ where: { targetId: created.id }, orderBy: { id: 'asc' } });
    expect(audit.map((e) => [e.organizationId, e.action])).toEqual(
      expect.arrayContaining([
        [op.organizationId, 'booking.created'],
        [agency.organizationId, 'booking.created'],
        [op.organizationId, 'booking.confirmed'],
        [agency.organizationId, 'booking.confirmed'],
      ]),
    );
  });

  it('releases capacity on reject, hold expiry and agency cancel; enforces the cancellation cut-off', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await activity(op.jar, { units: 10 });
    const slot = slotOf(a.activityId, at('09:00'), 3);

    const rejected = await ok(await request(agency.jar, op.organizationId, slot), 201);
    expect((await call(postReject, op.jar, { id: rejected.id, body: { reason: 'Hava durumu' } })).status).toBe(200);
    expect(await ok(await call(getBooking, agency.jar, { id: rejected.id }))).toMatchObject({
      status: 'CANCELLED',
      cancelSource: 'PROVIDER_REJECTED',
      cancelReason: 'Hava durumu',
    });
    expect(await heldAtNine(a.poolId)).toBe(0);

    // A lapsed hold cannot be confirmed; the worker job cancels it and releases everything.
    const lapsed = await ok(await request(agency.jar, op.organizationId, slot), 201);
    await db().booking.update({ where: { id: lapsed.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    const late = await call(postConfirm, op.jar, { id: lapsed.id, body: { unitPriceMinor: 200_000 } });
    expect(late.status).toBe(409);
    expect((await late.json()).reason).toBe('HOLD_EXPIRED');
    expect((await expireHeldBookings()).expired).toBeGreaterThanOrEqual(1);
    expect(await ok(await call(getBooking, agency.jar, { id: lapsed.id }))).toMatchObject({
      status: 'CANCELLED',
      cancelSource: 'HOLD_EXPIRED',
    });
    expect(await db().resourceAllocation.count({ where: { bookingId: lapsed.id, releasedAt: null } })).toBe(0);
    expect(await heldAtNine(a.poolId)).toBe(0);

    // Agency cancels its own pending request; a confirmed booking only until the cancellation cut-off.
    const pending = await ok(await request(agency.jar, op.organizationId, slot), 201);
    await ok(await call(postCancel, agency.jar, { id: pending.id, body: { reason: 'Misafir vazgeçti' } }));
    expect((await db().booking.findUniqueOrThrow({ where: { id: pending.id } })).cancelSource).toBe('AGENCY_CANCELLED');
    await ok(
      await call(putSettings, op.jar, {
        method: 'PUT',
        body: { cancellationCutoffMinutes: 10 * 24 * 60 }, // 10 days: the booking (5 days ahead) is inside it
      }),
    );
    const confirmed = await ok(await request(agency.jar, op.organizationId, slot), 201);
    await ok(await call(postConfirm, op.jar, { id: confirmed.id, body: { unitPriceMinor: 200_000 } }));
    const tooLate = await call(postCancel, agency.jar, { id: confirmed.id, body: { reason: 'Geç iptal' } });
    expect(tooLate.status).toBe(409);
    expect((await tooLate.json()).reason).toBe('CANCELLATION_CUTOFF_PASSED');
    await ok(await call(postCancel, op.jar, { id: confirmed.id, body: { reason: 'Organizasyon iptal etti' } }));
    expect(await heldAtNine(a.poolId)).toBe(0);
  });

  it('never oversells under concurrent agency and staff requests', async () => {
    const op = await org('PROVIDER');
    const agencies = await Promise.all([org('AGENCY'), org('AGENCY')]);
    const a = await activity(op.jar, { units: 5 });
    const slot = slotOf(a.activityId, at('09:00'), 2);
    // Two agency requests (pending holds) and two staff bookings compete for the same 5 ATVs.
    const results = await Promise.all([
      ...agencies.map((ag) => request(ag.jar, op.organizationId, slot)),
      book(op.jar, slot),
      book(op.jar, slot),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409, 409]); // 2 + 2 of 5; the next 2 do not fit
    const refused = await Promise.all(results.filter((r) => r.status === 409).map((r) => r.json()));
    expect(refused.map((p: { code: string }) => p.code)).toEqual(['CAPACITY_EXCEEDED', 'CAPACITY_EXCEEDED']);
    expect(await heldAtNine(a.poolId)).toBe(4);
  });

  it('refuses bookings at a suspended provider and from provider accounts', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await activity(op.jar);
    const slot = slotOf(a.activityId, at('09:00'));
    expect((await request(op.jar, op.organizationId, slot)).status).toBe(403); // KIND_REQUIRED
    await db().organizationProfile.update({
      where: { organizationId: op.organizationId },
      data: { status: 'SUSPENDED' },
    });
    expect((await request(agency.jar, op.organizationId, slot)).status).toBe(404);
  });

  it('expires a batch of holds on a shared pool in one run', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await activity(op.jar, { units: 20 });
    const slot = slotOf(a.activityId, at('09:00'), 2);
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await ok(await request(agency.jar, op.organizationId, slot), 201)).id);
    await db().booking.updateMany({ where: { id: { in: ids } }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    await Promise.all([expireHeldBookings(2), expireHeldBookings(2)]);
    await expireHeldBookings();
    expect(await db().booking.count({ where: { id: { in: ids }, status: 'CANCELLED' } })).toBe(3);
    expect(await heldAtNine(a.poolId)).toBe(0);
  });

  it('pages the booking list with a cursor', async () => {
    const op = await org('PROVIDER');
    const agency = await org('AGENCY');
    const a = await activity(op.jar, { units: 30 });
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ids.push((await ok(await request(agency.jar, op.organizationId, slotOf(a.activityId, at('09:00'))), 201)).id);
    }
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: { data: { id: string }[]; nextCursor: string | null } = await ok(
        await call(listBookings, agency.jar, {
          query: `from=${day}&to=${day}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        }),
      );
      seen.push(...page.data.map((b) => b.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.sort()).toEqual(ids.sort());
    expect((await call(listBookings, agency.jar, { query: `from=${day}&to=${day}&cursor=bad` })).status).toBe(422);
  });
});
