import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putCategories } from '@/app/api/v1/activities/[id]/participant-categories/route';
import { PUT as putRequirements } from '@/app/api/v1/activities/[id]/resource-requirements/route';
import { GET as getActivity, PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { GET as listActivities, POST as postActivity } from '@/app/api/v1/activities/route';
import { GET as getSettings, PUT as putSettings } from '@/app/api/v1/booking-settings/route';
import { PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { POST as postPool } from '@/app/api/v1/resource-pools/route';
import { db } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';
import { call, createOrganization, verifiedUser } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-004-T002: activities (ADR-0011 modes and units), categories, requirements, readiness, defaults. */
describe('activities', () => {
  let outbox: Awaited<ReturnType<typeof useTestAuth>>;
  beforeAll(async () => {
    outbox = await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const operator = async () => {
    const user = await verifiedUser(outbox);
    return { ...user, ...(await createOrganization(user)) };
  };
  type Jar = Parameters<typeof call>[1];
  const create = async (jar: Jar, body: Record<string, unknown>) => {
    const response = await call(postActivity, jar, { body: { type: 'ATV', name: 'ATV Turu', ...body } });
    return { status: response.status, body: await response.json() };
  };
  const newPool = async (jar: Jar, name: string, quantity = 10) =>
    (await (await call(postPool, jar, { body: { name, kind: 'ATV', quantity } })).json()).id as string;
  const status = (jar: Jar, id: string, value: string) => call(postStatus, jar, { id, body: { status: value } });

  it('creates a session activity by participants with a default Adult category, and activates it once complete', async () => {
    const op = await operator();
    const { status: code, body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    expect(code).toBe(201);
    expect(body).toMatchObject({
      status: 'DRAFT',
      durationMinutes: 60,
      effectiveBookingCutoffMinutes: 60,
      effectiveCancellationCutoffMinutes: 1440,
    });
    expect(body.categories).toEqual([expect.objectContaining({ code: 'ADULT', capacityWeight: 1 })]);

    const detail = await (await call(getActivity, op.jar, { id: body.id })).json();
    expect(detail.readiness).toEqual(['CAPACITY_LIMIT_MISSING']);
    const refused = await status(op.jar, body.id, 'ACTIVE');
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'NOT_READY', issues: ['CAPACITY_LIMIT_MISSING'] });

    const atv = await newPool(op.jar, 'ATV');
    const withReq = await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: { requirements: [{ poolId: atv, mode: 'PER_GROUP', quantity: 1, groupSize: 2 }] },
    });
    expect(withReq.status).toBe(200);
    expect((await withReq.json()).readiness).toEqual([]);
    const activated = await status(op.jar, body.id, 'ACTIVE');
    expect(activated.status).toBe(200);
    expect((await activated.json()).activity.status).toBe('ACTIVE');

    // an active activity must stay sellable
    const removeAll = await call(putRequirements, op.jar, { id: body.id, method: 'PUT', body: { requirements: [] } });
    expect(removeAll.status).toBe(409);
    const noDuration = await call(patchActivity, op.jar, {
      id: body.id,
      method: 'PATCH',
      body: { durationMinutes: null },
    });
    expect(noDuration.status).toBe(409);
    const structure = await call(patchActivity, op.jar, {
      id: body.id,
      method: 'PATCH',
      body: { bookingMode: 'RENTAL' },
    });
    expect(await structure.json()).toMatchObject({ reason: 'STRUCTURE_LOCKED' });
    // its pool cannot be archived
    const archive = await call(patchPool, op.jar, { id: atv, method: 'PATCH', body: { archived: true } });
    expect(await archive.json()).toMatchObject({ reason: 'POOL_IN_USE' });

    const actions = (
      await db().auditLog.findMany({
        where: { organizationId: op.organizationId, targetId: body.id },
        orderBy: { occurredAt: 'asc' },
      })
    ).map((a) => a.action);
    expect(actions).toEqual(['activity.created', 'activity.requirements_replaced', 'activity.status_changed']);
  });

  it('supports rentals booked by resource count (ADR-0011)', async () => {
    const op = await operator();
    const { body } = await create(op.jar, {
      name: 'ATV Kiralama',
      bookingMode: 'RENTAL',
      bookingUnit: 'RESOURCE',
    });
    expect(body).toMatchObject({
      durationMinutes: 60,
      rentalMinMinutes: 60,
      rentalMaxMinutes: 60,
      rentalStepMinutes: 60,
      categories: [],
    });
    const atv = await newPool(op.jar, 'ATV Filo', 12);
    const guides = await newPool(op.jar, 'Rehber', 3);

    const wrongMode = await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: { requirements: [{ poolId: atv, mode: 'PER_PARTICIPANT', quantity: 1 }] },
    });
    expect(wrongMode.status).toBe(422);
    const twoUnits = await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: {
        requirements: [
          { poolId: atv, mode: 'PER_UNIT', quantity: 1 },
          { poolId: guides, mode: 'PER_UNIT', quantity: 1 },
        ],
      },
    });
    expect(twoUnits.status).toBe(422);
    await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: {
        requirements: [
          { poolId: atv, mode: 'PER_UNIT', quantity: 1 },
          { poolId: guides, mode: 'PER_BOOKING', quantity: 1 },
        ],
      },
    });
    // New activities open daily 09:00–18:00 (ADR-0015); without opening hours nothing can be sold.
    expect((await (await call(getActivity, op.jar, { id: body.id })).json()).readiness).toEqual([]);
    await call(patchActivity, op.jar, { id: body.id, method: 'PATCH', body: { openingHours: [] } });
    expect((await (await call(getActivity, op.jar, { id: body.id })).json()).readiness).toEqual([
      'OPENING_HOURS_MISSING',
    ]);

    const badHours = await call(patchActivity, op.jar, {
      id: body.id,
      method: 'PATCH',
      body: { openingHours: [{ weekday: 1, open: '18:00', close: '09:00' }] },
    });
    expect(badHours.status).toBe(422);
    const overlapping = await call(patchActivity, op.jar, {
      id: body.id,
      method: 'PATCH',
      body: {
        openingHours: [
          { weekday: 1, open: '09:00', close: '12:00' },
          { weekday: 1, open: '11:00', close: '18:00' },
        ],
      },
    });
    expect(overlapping.status).toBe(422);
    // several ranges per weekday (e.g. a lunch break on Mondays)
    const hours = [
      { weekday: 1, open: '09:00', close: '12:00' },
      { weekday: 1, open: '14:00', close: '18:00' },
      ...Array.from({ length: 6 }, (_, i) => ({ weekday: i + 2, open: '09:00', close: '18:00' })),
    ];
    const updated = await call(patchActivity, op.jar, {
      id: body.id,
      method: 'PATCH',
      body: { openingHours: hours, maxParticipantsPerResource: 2, bufferMinutes: 15 },
    });
    expect(updated.status).toBe(200);
    const detail = await updated.json();
    expect(detail.readiness).toEqual([]);
    expect(detail.activity.openingHours).toEqual(hours);
    expect((await status(op.jar, body.id, 'ACTIVE')).status).toBe(200);

    expect((await call(putCategories, op.jar, { id: body.id, method: 'PUT', body: { categories: [] } })).status).toBe(
      409,
    ); // not used
  });

  it('treats requirements on archived pools as missing when activating', async () => {
    const op = await operator();
    const { body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    const atv = await newPool(op.jar, 'Old ATVs');
    await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: { requirements: [{ poolId: atv, mode: 'PER_PARTICIPANT', quantity: 1 }] },
    });
    expect((await call(patchPool, op.jar, { id: atv, method: 'PATCH', body: { archived: true } })).status).toBe(200); // draft: allowed
    const refused = await status(op.jar, body.id, 'ACTIVE');
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'NOT_READY', issues: ['CAPACITY_LIMIT_MISSING'] });

    // saving requirements that still name the archived pool is refused, not silently dropped
    const resaved = await call(putRequirements, op.jar, {
      id: body.id,
      method: 'PUT',
      body: { requirements: [{ poolId: atv, mode: 'PER_PARTICIPANT', quantity: 1 }] },
    });
    expect(resaved.status).toBe(409);
    expect(await resaved.json()).toMatchObject({ reason: 'POOL_ARCHIVED', poolIds: [atv] });
    expect(await db().activityResourceRequirement.count({ where: { activityId: body.id } })).toBe(1);
  });

  it('keeps the participant minimum at or below the maximum across partial updates', async () => {
    const op = await operator();
    const { body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    const patch = (fields: Record<string, unknown>) =>
      call(patchActivity, op.jar, { id: body.id, method: 'PATCH', body: fields });
    expect((await patch({ minParticipants: 2, maxParticipantsPerBooking: 6 })).status).toBe(200);
    const tooHigh = await patch({ minParticipants: 7 });
    expect(tooHigh.status).toBe(422);
    expect(await tooHigh.json()).toMatchObject({
      reason: 'MIN_ABOVE_MAX',
      errors: [{ pointer: '/minParticipants', code: 'MIN_ABOVE_MAX' }],
    });
    expect((await patch({ maxParticipantsPerBooking: 1 })).status).toBe(422);
    expect((await patch({ maxParticipantsPerBooking: null, minParticipants: 7 })).status).toBe(200);
  });

  it('never ends with an ACTIVE activity on an archived pool (concurrent activation and archival)', async () => {
    const op = await operator();
    for (let round = 0; round < 5; round++) {
      const { body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
      const pool = await newPool(op.jar, `Race ${round}`);
      await call(putRequirements, op.jar, {
        id: body.id,
        method: 'PUT',
        body: { requirements: [{ poolId: pool, mode: 'PER_PARTICIPANT', quantity: 1 }] },
      });
      await Promise.all([
        status(op.jar, body.id, 'ACTIVE'),
        call(patchPool, op.jar, { id: pool, method: 'PATCH', body: { archived: true } }),
      ]);
      const activity = await db().activity.findUniqueOrThrow({ where: { id: body.id } });
      const archived = (await db().resourcePool.findUniqueOrThrow({ where: { id: pool } })).archivedAt !== null;
      expect(activity.status === 'ACTIVE' && archived).toBe(false);
    }
  });

  it('replaces participant categories and validates them', async () => {
    const op = await operator();
    const { body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    const categories = [
      { code: 'ADULT', name: 'Yetişkin', capacityWeight: 1 },
      { code: 'CHILD', name: 'Çocuk', capacityWeight: 1, minAge: 6, maxAge: 12 },
      { code: 'INFANT', name: 'Bebek', capacityWeight: 0, maxAge: 2 },
    ];
    const replaced = await call(putCategories, op.jar, { id: body.id, method: 'PUT', body: { categories } });
    expect(replaced.status).toBe(200);
    expect((await replaced.json()).activity.categories.map((c: { code: string }) => c.code)).toEqual([
      'ADULT',
      'CHILD',
      'INFANT',
    ]);
    expect(
      (
        await call(putCategories, op.jar, {
          id: body.id,
          method: 'PUT',
          body: { categories: [categories[0], categories[0]] },
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await call(putCategories, op.jar, {
          id: body.id,
          method: 'PUT',
          body: { categories: [{ ...categories[1], minAge: 13 }] },
        })
      ).status,
    ).toBe(422);
  });

  it('lets owners and managers set organization defaults; activities without overrides follow them', async () => {
    const op = await operator();
    expect(await (await call(getSettings, op.jar)).json()).toEqual({
      bookingCutoffMinutes: 60,
      cancellationCutoffMinutes: 1440,
      cancellationPolicy: null,
    });
    const { body } = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    const own = await create(op.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    await call(patchActivity, op.jar, {
      id: own.body.id,
      method: 'PATCH',
      body: {
        bookingCutoffMinutes: 15,
        cancellationPolicy: '24 saat öncesine kadar ücretsiz.',
        cancellationFeePercent: 50,
      },
    });

    const manager = await verifiedUser(outbox);
    await db().member.create({
      data: { id: uuidv7(), organizationId: op.organizationId, userId: manager.id, role: 'manager' },
    });
    const updated = await call(putSettings, manager.jar, {
      method: 'PUT',
      body: { bookingCutoffMinutes: 120, cancellationCutoffMinutes: 2880 },
    });
    expect(updated.status).toBe(200);
    const list = (await (await call(listActivities, op.jar)).json()).data as {
      id: string;
      effectiveBookingCutoffMinutes: number;
      effectiveCancellationCutoffMinutes: number;
      cancellationFeePercent: number | null;
    }[];
    expect(list.find((a) => a.id === body.id)).toMatchObject({
      effectiveBookingCutoffMinutes: 120,
      effectiveCancellationCutoffMinutes: 2880,
    });
    expect(list.find((a) => a.id === own.body.id)).toMatchObject({
      effectiveBookingCutoffMinutes: 15,
      effectiveCancellationCutoffMinutes: 2880,
      cancellationFeePercent: 50,
    });

    const staff = await verifiedUser(outbox);
    await db().member.create({
      data: { id: uuidv7(), organizationId: op.organizationId, userId: staff.id, role: 'reservationStaff' },
    });
    expect((await call(putSettings, staff.jar, { method: 'PUT', body: { bookingCutoffMinutes: 0 } })).status).toBe(403);
    expect((await call(listActivities, staff.jar)).status).toBe(200);
    expect((await create(staff.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' })).status).toBe(403);
  });

  it('isolates tenants and rejects foreign pools', async () => {
    const a = await operator();
    const b = await operator();
    const { body } = await create(a.jar, { bookingMode: 'SESSION', bookingUnit: 'PARTICIPANT' });
    const foreignPool = await newPool(b.jar, 'B pool');
    expect((await call(getActivity, b.jar, { id: body.id })).status).toBe(404);
    expect((await call(patchActivity, b.jar, { id: body.id, method: 'PATCH', body: { type: 'X' } })).status).toBe(404);
    expect((await status(b.jar, body.id, 'ARCHIVED')).status).toBe(404);
    const foreign = await call(putRequirements, a.jar, {
      id: body.id,
      method: 'PUT',
      body: { requirements: [{ poolId: foreignPool, mode: 'PER_PARTICIPANT', quantity: 1 }] },
    });
    expect(foreign.status).toBe(404);
    expect((await (await call(listActivities, b.jar)).json()).data).toEqual([]);
    const partner = await verifiedUser(outbox);
    await createOrganization(partner, { kind: 'AGENCY' });
    expect((await call(listActivities, partner.jar)).status).toBe(403);
  });
});
