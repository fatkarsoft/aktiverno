import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { POST as postApproveChange } from '@/app/api/v1/bookings/[id]/change/approve/route';
import { POST as postRejectChange } from '@/app/api/v1/bookings/[id]/change/reject/route';
import { POST as postConfirm } from '@/app/api/v1/bookings/[id]/confirm/route';
import { PATCH as patchBooking } from '@/app/api/v1/bookings/[id]/route';
import { db } from '@/infrastructure/database/client';
import { call } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { activity, agencyBook, book, dayAhead, ok, organization, slot } from './fixtures';

/**
 * Owner requests of 2026-12-20: the customer's phone is validated and written one way, a booking may have a pick-up
 * transfer with a place, and on ATV activities N vehicles carry 2N or 2N − 1 people.
 */
describe('booking customer, transfer and ATV riders', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const day = dayAhead(6);
  const at = (time: string) => `${day}T${time}`;
  const patch = (jar: Parameters<typeof call>[1], id: string, body: Record<string, unknown>) =>
    call(patchBooking, jar, { id, method: 'PATCH', body });
  const reason = async (response: Response) => ((await response.json()) as { reason?: string }).reason;

  it('allows 2N or 2N − 1 people on ATV activities, for staff, agencies and edits', async () => {
    const op = await organization();
    const atv = await activity(op.jar, { units: 10, type: 'ATV' });
    const tooFew = await book(op.jar, slot(atv.activityId, at('09:00'), 3, 4));
    expect(tooFew.status).toBe(422);
    expect(await reason(tooFew)).toBe('PARTICIPANTS_PER_VEHICLE');
    expect((await book(op.jar, slot(atv.activityId, at('09:00'), 3, 7))).status).toBe(422);
    const five = await ok(await book(op.jar, slot(atv.activityId, at('09:00'), 3, 5)), 201);
    await ok(await book(op.jar, slot(atv.activityId, at('10:00'), 3, 6)), 201);

    const agency = await organization('AGENCY');
    expect((await agencyBook(agency.jar, op.organizationId, slot(atv.activityId, at('11:00'), 2, 2))).status).toBe(422);
    await ok(await agencyBook(agency.jar, op.organizationId, slot(atv.activityId, at('11:00'), 2, 3)), 201);

    // People alone, and vehicles with people.
    expect(await reason(await patch(op.jar, five.id, { participants: 4 }))).toBe('PARTICIPANTS_PER_VEHICLE');
    expect(await reason(await patch(op.jar, five.id, { units: 4 }))).toBe('PARTICIPANTS_PER_VEHICLE');
    expect(await ok(await patch(op.jar, five.id, { units: 4, participants: 8 }))).toMatchObject({
      units: 4,
      participants: 8,
    });

    // Other activities keep free people counts.
    const tour = await activity(op.jar, { units: 10, type: 'Balon', name: 'Balon' });
    await ok(await book(op.jar, slot(tour.activityId, at('09:00'), 3, 1)), 201);
  });

  it('holds the ATV people count with a change request: a rejected request leaves 2N or 2N − 1 people', async () => {
    const op = await organization();
    const agency = await organization('AGENCY');
    const atv = await activity(op.jar, { units: 10, type: 'ATV' });
    const b = await ok(await agencyBook(agency.jar, op.organizationId, slot(atv.activityId, at('13:00'), 2, 4)), 201);
    await ok(await call(postConfirm, op.jar, { id: b.id, body: { unitPriceMinor: 100_000 } }));

    const requested = await ok(await patch(agency.jar, b.id, { units: 3, participants: 6 }));
    expect(requested).toMatchObject({ units: 2, participants: 4, pendingChange: { units: 3 } });
    expect(await ok(await call(postRejectChange, op.jar, { id: b.id, body: { reason: 'Dolu' } }))).toMatchObject({
      units: 2,
      participants: 4,
    });

    await ok(await patch(agency.jar, b.id, { units: 3, participants: 5 }));
    expect(await ok(await call(postApproveChange, op.jar, { id: b.id, body: {} }))).toMatchObject({
      units: 3,
      participants: 5,
    });
  });

  it('writes the customer phone one way and refuses what is not a phone number', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 5 });
    const local = await ok(
      await book(op.jar, { ...slot(a.activityId, at('09:00')), leadGuestPhone: '0555 111 22 33' }),
      201,
    );
    expect(local.leadGuestPhone).toBe('+90 555 111 22 33');
    const foreign = await ok(
      await book(op.jar, { ...slot(a.activityId, at('10:00')), leadGuestPhone: '0049 30 1234567' }),
      201,
    );
    expect(foreign.leadGuestPhone).toBe('+49301234567');
    for (const phone of ['0555 111 22', '12345', '+90 155 111 22 33'])
      expect((await book(op.jar, { ...slot(a.activityId, at('11:00')), leadGuestPhone: phone })).status).toBe(422);
    expect((await ok(await patch(op.jar, local.id, { leadGuestPhone: '5321234567' }))).leadGuestPhone).toBe(
      '+90 532 123 45 67',
    );
  });

  it('keeps a pick-up place only with a transfer', async () => {
    const op = await organization();
    const a = await activity(op.jar, { units: 5 });
    const missing = await book(op.jar, { ...slot(a.activityId, at('09:00')), hasTransfer: true });
    expect(missing.status).toBe(422);
    expect(await reason(missing)).toBe('PICKUP_PLACE_REQUIRED');
    const plain = await ok(await book(op.jar, { ...slot(a.activityId, at('09:00')), pickupPlace: 'Ignored' }), 201);
    expect(plain).toMatchObject({ hasTransfer: false, pickupPlace: null });
    const picked = await ok(
      await book(op.jar, { ...slot(a.activityId, at('10:00')), hasTransfer: true, pickupPlace: 'Kaya Otel, Göreme' }),
      201,
    );
    expect(picked).toMatchObject({ hasTransfer: true, pickupPlace: 'Kaya Otel, Göreme' });
    // Editing other fields keeps it; switching the transfer off drops the place; on again needs a place.
    expect(await ok(await patch(op.jar, picked.id, { notes: 'Erken gelin' }))).toMatchObject({ hasTransfer: true });
    expect(await ok(await patch(op.jar, picked.id, { hasTransfer: false }))).toMatchObject({
      hasTransfer: false,
      pickupPlace: null,
    });
    expect(await reason(await patch(op.jar, picked.id, { hasTransfer: true }))).toBe('PICKUP_PLACE_REQUIRED');
  });
});
