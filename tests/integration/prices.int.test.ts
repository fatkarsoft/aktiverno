import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putCategories } from '@/app/api/v1/activities/[id]/participant-categories/route';
import { GET as getPrices, PUT as putPrices } from '@/app/api/v1/activities/[id]/prices/route';
import { PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postActivity } from '@/app/api/v1/activities/route';
import { POST as postMember } from '@/app/api/v1/members/route';
import { db } from '@/infrastructure/database/client';
import { priceOn } from '@/modules/catalog';
import { call, createOrganization, setPassword, signIn, verifiedUser } from './api-client';
import { restoreAuth, uniqueEmail, useTestAuth } from './auth-helpers';

/** SPR-005-T003: base prices (default + seasons) per participant category or per resource. */
describe('prices', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  type Jar = Parameters<typeof call>[1];
  const provider = async (kind: 'PROVIDER' | 'AGENCY' = 'PROVIDER') => {
    const user = await verifiedUser();
    return { ...user, ...(await createOrganization(user, { kind })) };
  };
  const activity = async (jar: Jar, bookingUnit = 'PARTICIPANT') =>
    (
      await (
        await call(postActivity, jar, {
          body: { type: 'Balon', name: 'Balon', bookingMode: 'SESSION', bookingUnit },
        })
      ).json()
    ).id as string;
  const put = (jar: Jar, id: string, prices: unknown[]) =>
    call(putPrices, jar, { id, method: 'PUT', body: { prices } });

  it('stores defaults and seasons per category and resolves the price of a day', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    await call(putCategories, op.jar, {
      id,
      method: 'PUT',
      body: {
        categories: [
          { code: 'ADULT', name: 'Yetişkin', capacityWeight: 1 },
          { code: 'CHILD', name: 'Çocuk', capacityWeight: 1 },
        ],
      },
    });
    let table = await (await call(getPrices, op.jar, { id })).json();
    expect(table).toEqual({ currency: 'TRY', prices: [], missing: ['ADULT', 'CHILD'] });

    const response = await put(op.jar, id, [
      { categoryCode: 'adult', validFrom: null, validTo: null, amountMinor: 250_000 },
      { categoryCode: 'CHILD', validFrom: null, validTo: null, amountMinor: 125_000 },
      { categoryCode: 'ADULT', validFrom: '2027-06-01', validTo: '2027-08-31', amountMinor: 300_000 },
    ]);
    expect(response.status).toBe(200);
    table = await response.json();
    expect(table.missing).toEqual([]);
    expect(table.prices[0]).toEqual({ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 250_000 });

    expect(await priceOn(op.organizationId, id, 'ADULT', '2027-07-15')).toEqual({
      amountMinor: 300_000,
      currency: 'TRY',
    });
    expect(await priceOn(op.organizationId, id, 'ADULT', '2027-09-01')).toEqual({
      amountMinor: 250_000,
      currency: 'TRY',
    });
    expect(await priceOn(op.organizationId, id, 'CHILD', '2027-07-15')).toEqual({
      amountMinor: 125_000,
      currency: 'TRY',
    });
    expect(await priceOn(op.organizationId, id, 'INFANT', '2027-07-15')).toBeNull();

    // removing a category removes its prices; editing other categories keeps them (prices follow codes)
    await call(putCategories, op.jar, {
      id,
      method: 'PUT',
      body: { categories: [{ code: 'ADULT', name: 'Büyük', capacityWeight: 1 }] },
    });
    table = await (await call(getPrices, op.jar, { id })).json();
    expect(table.prices.map((p: { categoryCode: string }) => p.categoryCode)).toEqual(['ADULT', 'ADULT']);

    const audit = await db().auditLog.findFirstOrThrow({ where: { targetId: id, action: 'activity.prices_replaced' } });
    expect(audit.changes).toMatchObject({ from: [], to: expect.any(Array) });
  });

  it('rejects invalid tables with row pointers', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const response = await put(op.jar, id, [
      { categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 1 },
      { categoryCode: 'ADULT', validFrom: '2027-06-01', validTo: '2027-06-30', amountMinor: 2 },
      { categoryCode: 'ADULT', validFrom: '2027-06-15', validTo: '2027-07-15', amountMinor: 3 },
      { categoryCode: 'GHOST', validFrom: null, validTo: null, amountMinor: 4 },
      { categoryCode: 'ADULT', validFrom: '2027-08-01', validTo: null, amountMinor: 5 },
    ]);
    expect(response.status).toBe(422);
    expect((await response.json()).errors).toEqual([
      { pointer: '/prices/3/categoryCode', code: 'UNKNOWN_CATEGORY' },
      { pointer: '/prices/4/validTo', code: 'PERIOD_INCOMPLETE' },
      { pointer: '/prices/2/validFrom', code: 'PERIOD_OVERLAP' },
    ]);
    expect(
      (await put(op.jar, id, [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: -1 }])).status,
    ).toBe(422);
    for (const bad of ['2027-02-30', '2027-13-01', '2027-2-01']) {
      const impossible = await put(op.jar, id, [
        { categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 1 },
        { categoryCode: 'ADULT', validFrom: '2027-02-01', validTo: bad, amountMinor: 2 },
      ]);
      expect(impossible.status).toBe(422);
      expect((await impossible.json()).errors[0].pointer).toBe('/prices/1/validTo');
    }
    expect(await db().activityPrice.count({ where: { activityId: id } })).toBe(0);
  });

  it('prices resources for activities booked by resource count and drops prices of the other unit', async () => {
    const op = await provider();
    const id = await activity(op.jar, 'RESOURCE');
    expect(
      (await put(op.jar, id, [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 1 }])).status,
    ).toBe(422);
    const ok = await put(op.jar, id, [{ categoryCode: null, validFrom: null, validTo: null, amountMinor: 90_000 }]);
    expect(await ok.json()).toMatchObject({ missing: [], prices: [{ categoryCode: null, amountMinor: 90_000 }] });
    await call(patchActivity, op.jar, { id, method: 'PATCH', body: { bookingUnit: 'PARTICIPANT' } }); // still a draft
    expect(await db().activityPrice.count({ where: { activityId: id } })).toBe(0);
  });

  it('is provider-only, permission-gated and tenant-isolated', async () => {
    const op = await provider();
    const id = await activity(op.jar);
    const prices = [{ categoryCode: 'ADULT', validFrom: null, validTo: null, amountMinor: 1 }];
    const agency = await provider('AGENCY');
    const denied = await put(agency.jar, id, prices);
    expect(await denied.json()).toMatchObject({ reason: 'KIND_REQUIRED' });
    const other = await provider();
    expect((await put(other.jar, id, prices)).status).toBe(404);
    expect((await call(getPrices, other.jar, { id })).status).toBe(404);

    const email = uniqueEmail();
    const added = await (await call(postMember, op.jar, { body: { name: 'Satış', email, role: 'salesStaff' } })).json();
    await setPassword(added.setPasswordLink.url);
    const staff = await signIn(email);
    expect((await put(staff, id, prices)).status).toBe(403);
    expect((await call(getPrices, staff, { id })).status).toBe(200);
  });
});
