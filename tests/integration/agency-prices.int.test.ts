import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getAgencies } from '@/app/api/v1/agencies/route';
import { DELETE as deleteAgencyPrice } from '@/app/api/v1/agency-prices/[id]/route';
import { GET as listAgencyPrices, PUT as putAgencyPrice } from '@/app/api/v1/agency-prices/route';
import { GET as getBooking } from '@/app/api/v1/bookings/[id]/route';
import { GET as listBookings } from '@/app/api/v1/bookings/route';
import { db } from '@/infrastructure/database/client';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot } from './fixtures';

/** Price definitions ("Fiyat Tanım", FR-PRC-05): a provider's default price per agency and activity. */
describe('agency price definitions', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const day = dayAhead(7);
  const at = (time: string) => `${day}T${time}`;
  const put = (jar: Parameters<typeof call>[1], body: Record<string, unknown>) =>
    call(putAgencyPrice, jar, { method: 'PUT', body });

  it('sets, replaces, lists and removes prices; only the provider sees and manages its own', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 5 });

    const agencies = await ok(await call(getAgencies, op.jar));
    expect(agencies.data).toContainEqual({ id: agency.organizationId, name: expect.any(String) });
    expect((await call(getAgencies, agency.jar)).status).toBe(403);

    const first = await ok(
      await put(op.jar, { agencyId: agency.organizationId, activityId: a.activityId, unitPriceMinor: 150_000 }),
    );
    const second = await ok(
      await put(op.jar, { agencyId: agency.organizationId, activityId: a.activityId, unitPriceMinor: 175_000 }),
    );
    expect(second).toMatchObject({ id: first.id, unitPriceMinor: 175_000, currency: 'TRY', activityId: a.activityId });
    const list = await ok(await call(listAgencyPrices, op.jar));
    expect(list.data).toEqual([
      expect.objectContaining({ id: first.id, agencyId: agency.organizationId, unitPriceMinor: 175_000 }),
    ]);

    // Not an agency, another provider's activity, a bad amount, agencies themselves.
    const other = await organization();
    expect(
      (await put(op.jar, { agencyId: other.organizationId, activityId: a.activityId, unitPriceMinor: 1 })).status,
    ).toBe(404);
    expect(
      (await put(other.jar, { agencyId: agency.organizationId, activityId: a.activityId, unitPriceMinor: 1 })).status,
    ).toBe(404);
    expect(
      (await put(op.jar, { agencyId: agency.organizationId, activityId: a.activityId, unitPriceMinor: -1 })).status,
    ).toBe(422);
    expect((await call(listAgencyPrices, agency.jar)).status).toBe(403);
    expect((await ok(await call(listAgencyPrices, other.jar))).data).toEqual([]);
    expect((await call(deleteAgencyPrice, other.jar, { method: 'DELETE', id: first.id })).status).toBe(404);

    expect((await call(deleteAgencyPrice, op.jar, { method: 'DELETE', id: first.id })).status).toBe(204);
    expect((await ok(await call(listAgencyPrices, op.jar))).data).toEqual([]);
  });

  it('suggests the defined price to the provider on a pending agency request, never to the agency', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const otherAgency = await organization('AGENCY');
    const a = await activity(op.jar, { units: 5 });
    await ok(await put(op.jar, { agencyId: agency.organizationId, activityId: a.activityId, unitPriceMinor: 120_000 }));

    const request = await ok(await agencyBook(agency.jar, op.organizationId, slot(a.activityId, at('09:00'), 2)), 201);
    const unpriced = await ok(
      await agencyBook(otherAgency.jar, op.organizationId, slot(a.activityId, at('10:00'), 1)),
      201,
    );
    const own = await ok(await book(op.jar, { ...slot(a.activityId, at('11:00'), 1), unitPriceMinor: 90_000 }), 201);

    expect(await ok(await call(getBooking, op.jar, { id: request.id }))).toMatchObject({
      suggestedUnitPriceMinor: 120_000,
    });
    expect(await ok(await call(getBooking, agency.jar, { id: request.id }))).toMatchObject({
      suggestedUnitPriceMinor: null,
    });
    expect(await ok(await call(getBooking, op.jar, { id: unpriced.id }))).toMatchObject({
      suggestedUnitPriceMinor: null,
    });
    expect(await ok(await call(getBooking, op.jar, { id: own.id }))).toMatchObject({ suggestedUnitPriceMinor: null });

    const page = await ok(await call(listBookings, op.jar, { query: `from=${day}&to=${day}` }));
    const byId = new Map(
      page.data.map((b: { id: string; suggestedUnitPriceMinor: number | null }) => [b.id, b.suggestedUnitPriceMinor]),
    );
    expect([byId.get(request.id), byId.get(unpriced.id), byId.get(own.id)]).toEqual([120_000, null, null]);
  });
});
