import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PUT as putPool } from '@/app/api/v1/activities/[id]/pool/route';
import { GET as getActivity, PATCH as patchActivity } from '@/app/api/v1/activities/[id]/route';
import { POST as postStatus } from '@/app/api/v1/activities/[id]/status/route';
import { GET as listActivities, POST as postActivity } from '@/app/api/v1/activities/route';
import { GET as getSettings, PUT as putSettings } from '@/app/api/v1/booking-settings/route';
import { PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { db } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';
import { call, createOrganization, verifiedUser } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';
import { everyDay, ok, organization, resourcePool, type Jar } from './fixtures';

/** Activities (ADR-0016): name, duration, opening hours and the pool they sell; readiness; organization defaults. */
describe('activities', () => {
  beforeAll(async () => {
    await useTestAuth(inject('databaseUrl'));
  });
  afterAll(async () => {
    await db().$disconnect();
    await restoreAuth();
  });

  const create = async (jar: Jar, body: Record<string, unknown> = {}) => {
    const response = await call(postActivity, jar, { body: { type: 'ATV', name: 'ATV Turu', ...body } });
    return { status: response.status, body: await response.json() };
  };
  const detail = async (jar: Jar, id: string) => ok(await call(getActivity, jar, { id }));
  const status = (jar: Jar, id: string, value: string) => call(postStatus, jar, { id, body: { status: value } });
  const setPool = (jar: Jar, id: string, poolId: string | null) =>
    call(putPool, jar, { id, method: 'PUT', body: { poolId } });

  it('creates with a type and a name, open daily 09:00–18:00 for 60 minutes, and activates once it has a pool', async () => {
    const op = await organization();
    const { status: created, body } = await create(op.jar);
    expect(created).toBe(201);
    expect(body).toMatchObject({ type: 'ATV', name: 'ATV Turu', durationMinutes: 60, status: 'DRAFT' });
    expect(body.openingHours).toEqual(everyDay('09:00', '18:00'));
    expect(body).not.toHaveProperty('bookingMode');
    // The retired model's fields are refused (ADR-0016).
    expect((await create(op.jar, { bookingMode: 'SESSION' })).status).toBe(422);
    for (const field of [{ meetingPoint: 'Otel' }, { bufferMinutes: 15 }, { sessionCapacity: 10 }]) {
      expect((await call(patchActivity, op.jar, { id: body.id, method: 'PATCH', body: field })).status).toBe(422);
    }

    expect((await detail(op.jar, body.id)).readiness).toEqual(['POOL_MISSING']);
    const refused = await status(op.jar, body.id, 'ACTIVE');
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ reason: 'NOT_READY', issues: ['POOL_MISSING'] });

    const poolId = await resourcePool(op.jar, 8, 'ATV filosu');
    const withPool = await ok(await setPool(op.jar, body.id, poolId));
    expect(withPool).toMatchObject({
      pool: { poolId, poolName: 'ATV filosu', quantity: 8, archived: false },
      readiness: [],
    });
    expect((await ok(await status(op.jar, body.id, 'ACTIVE'))).activity.status).toBe('ACTIVE');
    // Choosing the same pool again changes nothing; the pool change is audited once.
    await ok(await setPool(op.jar, body.id, poolId));
    expect(await db().auditLog.count({ where: { targetId: body.id, action: 'activity.pool_changed' } })).toBe(1);

    // Duration and hours: validated; an active activity must keep hours and a pool.
    const patch = (fields: Record<string, unknown>) =>
      call(patchActivity, op.jar, { id: body.id, method: 'PATCH', body: fields });
    expect((await ok(await patch({ durationMinutes: 90 }))).activity.durationMinutes).toBe(90);
    expect((await patch({ durationMinutes: 1441 })).status).toBe(422);
    expect((await patch({ durationMinutes: 0 })).status).toBe(422);
    expect((await patch({ openingHours: [{ weekday: 1, open: '12:00', close: '09:00' }] })).status).toBe(422);
    const noHours = await patch({ openingHours: [] });
    expect(await noHours.json()).toMatchObject({ reason: 'NOT_READY', issues: ['OPENING_HOURS_MISSING'] });
    expect(await (await setPool(op.jar, body.id, null)).json()).toMatchObject({
      reason: 'NOT_READY',
      issues: ['POOL_MISSING'],
    });
    await ok(await status(op.jar, body.id, 'DRAFT'));
    expect((await ok(await setPool(op.jar, body.id, null))).pool).toBeNull();
  });

  it('treats an archived pool as missing, and refuses to sell one', async () => {
    const op = await organization();
    const { body } = await create(op.jar);
    const old = await resourcePool(op.jar, 3, 'Eski ATVler');
    await ok(await setPool(op.jar, body.id, old));
    expect((await call(patchPool, op.jar, { id: old, method: 'PATCH', body: { archived: true } })).status).toBe(200); // draft: allowed
    expect((await detail(op.jar, body.id)).readiness).toEqual(['POOL_MISSING']);
    expect(await (await status(op.jar, body.id, 'ACTIVE')).json()).toMatchObject({
      reason: 'NOT_READY',
      issues: ['POOL_MISSING'],
    });
    const resaved = await setPool(op.jar, body.id, old);
    expect(resaved.status).toBe(409);
    expect(await resaved.json()).toMatchObject({ reason: 'POOL_ARCHIVED', poolIds: [old] });
  });

  it('never ends with an ACTIVE activity on an archived pool (concurrent activation and archival)', async () => {
    const op = await organization();
    for (let round = 0; round < 5; round++) {
      const { body } = await create(op.jar);
      const pool = await resourcePool(op.jar, 3, `Race ${round}`);
      await ok(await setPool(op.jar, body.id, pool));
      await Promise.all([
        status(op.jar, body.id, 'ACTIVE'),
        call(patchPool, op.jar, { id: pool, method: 'PATCH', body: { archived: true } }),
      ]);
      const activity = await db().activity.findUniqueOrThrow({ where: { id: body.id } });
      const archived = (await db().resourcePool.findUniqueOrThrow({ where: { id: pool } })).archivedAt !== null;
      expect(activity.status === 'ACTIVE' && archived).toBe(false);
    }
  });

  it('lets owners and managers set organization defaults that every activity follows', async () => {
    const op = await organization();
    expect(await ok(await call(getSettings, op.jar))).toEqual({
      bookingCutoffMinutes: 60,
      cancellationCutoffMinutes: 1440,
      cancellationPolicy: null,
    });
    const { body } = await create(op.jar);
    const manager = await verifiedUser();
    await db().member.create({
      data: { id: uuidv7(), organizationId: op.organizationId, userId: manager.id, role: 'manager' },
    });
    await ok(
      await call(putSettings, manager.jar, {
        method: 'PUT',
        body: { bookingCutoffMinutes: 120, cancellationCutoffMinutes: 2880, cancellationPolicy: 'Ücretsiz iptal.' },
      }),
    );
    const list = (await ok(await call(listActivities, op.jar))).data as { id: string }[];
    expect(list.find((a) => a.id === body.id)).toMatchObject({
      bookingCutoffMinutes: 120,
      cancellationCutoffMinutes: 2880,
      cancellationPolicy: 'Ücretsiz iptal.',
    });

    const staff = await verifiedUser();
    await db().member.create({
      data: { id: uuidv7(), organizationId: op.organizationId, userId: staff.id, role: 'reservationStaff' },
    });
    expect((await call(putSettings, staff.jar, { method: 'PUT', body: { bookingCutoffMinutes: 0 } })).status).toBe(403);
    expect((await call(listActivities, staff.jar)).status).toBe(200);
    expect((await create(staff.jar)).status).toBe(403);
    expect((await setPool(staff.jar, body.id, null)).status).toBe(403);
  });

  it('isolates tenants and rejects foreign pools', async () => {
    const a = await organization();
    const b = await organization();
    const { body } = await create(a.jar);
    const foreignPool = await resourcePool(b.jar, 2, 'B havuzu');
    expect((await call(getActivity, b.jar, { id: body.id })).status).toBe(404);
    expect((await call(patchActivity, b.jar, { id: body.id, method: 'PATCH', body: { type: 'X' } })).status).toBe(404);
    expect((await status(b.jar, body.id, 'ARCHIVED')).status).toBe(404);
    expect((await setPool(b.jar, body.id, foreignPool)).status).toBe(404);
    expect((await setPool(a.jar, body.id, foreignPool)).status).toBe(404);
    expect((await ok(await call(listActivities, b.jar))).data).toEqual([]);
    const agencyOwner = await verifiedUser();
    await createOrganization(agencyOwner, { kind: 'AGENCY' });
    expect((await call(listActivities, agencyOwner.jar)).status).toBe(403);
  });
});
