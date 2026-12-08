import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { GET as getPool, PATCH as patchPool } from '@/app/api/v1/resource-pools/[id]/route';
import { POST as postUnit } from '@/app/api/v1/resource-pools/[id]/units/route';
import { GET as listPools, POST as postPool } from '@/app/api/v1/resource-pools/route';
import { DELETE as deleteUnavailability } from '@/app/api/v1/resource-unavailabilities/[id]/route';
import { GET as listUnavailability, POST as postUnavailability } from '@/app/api/v1/resource-unavailabilities/route';
import { PATCH as patchUnit } from '@/app/api/v1/resource-units/[id]/route';
import { db } from '@/infrastructure/database/client';
import { uuidv7 } from '@/shared/ids';
import { call, createOrganization, verifiedUser } from './api-client';
import { restoreAuth, useTestAuth } from './auth-helpers';

/** SPR-004: resource pools, units and unavailability (FR-RES-01…03, BR-CAP-06 vs unavailability) against PostgreSQL. */
describe('resources', () => {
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
    const org = await createOrganization(user);
    return { ...user, ...org };
  };
  const pool = async (jar: Parameters<typeof call>[1], body: Record<string, unknown>) => {
    const response = await call(postPool, jar, { body });
    return { status: response.status, body: await response.json() };
  };
  const unavailable = (jar: Parameters<typeof call>[1], body: Record<string, unknown>) =>
    call(postUnavailability, jar, { body: { reason: 'MAINTENANCE', ...body } });

  it('creates pools, rejects duplicates and audits', async () => {
    const op = await operator();
    const created = await pool(op.jar, { name: 'ATV Single', kind: 'ATV', quantity: 12 });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'ATV Single', quantity: 12, tracksUnits: false });
    expect((await pool(op.jar, { name: 'ATV Single', kind: 'ATV', quantity: 1 })).status).toBe(409);
    expect((await pool(op.jar, { name: 'Bad', kind: 'ATV', quantity: -1 })).status).toBe(422);
    const list = await (await call(listPools, op.jar)).json();
    expect(list.data.map((p: { name: string }) => p.name)).toEqual(['ATV Single']);
    const audit = await db().auditLog.findFirst({
      where: { organizationId: op.organizationId, action: 'resource_pool.created' },
    });
    expect(audit?.changes).toMatchObject({ name: 'ATV Single', quantity: 12 });
  });

  it('is provider-only and permission-gated', async () => {
    const partner = await verifiedUser(outbox);
    await createOrganization(partner, { kind: 'AGENCY' });
    const denied = await call(listPools, partner.jar);
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ reason: 'KIND_REQUIRED' });
    // writes too: the kind is checked before the (kind-filtered) permission, so the reason is consistent
    const write = await pool(partner.jar, { name: 'X', kind: 'Y', quantity: 1 });
    expect(write.status).toBe(403);
    expect(write.body).toMatchObject({ reason: 'KIND_REQUIRED' });

    const op = await operator();
    const staff = await verifiedUser(outbox);
    await db().member.create({
      data: { id: uuidv7(), organizationId: op.organizationId, userId: staff.id, role: 'salesStaff' },
    });
    expect((await call(listPools, staff.jar)).status).toBe(200); // members may read
    expect((await pool(staff.jar, { name: 'X', kind: 'Y', quantity: 1 })).status).toBe(403);
  });

  it('keeps the quantity of unit-tracking pools equal to their active units', async () => {
    const op = await operator();
    const { body: horses } = await pool(op.jar, { name: 'Horses', kind: 'Horse', quantity: 99, tracksUnits: true });
    expect(horses.quantity).toBe(0);
    const units = [];
    for (const code of ['Rüzgar', 'Yıldız', 'Duman']) {
      const response = await call(postUnit, op.jar, { id: horses.id, body: { code } });
      expect(response.status).toBe(201);
      units.push(await response.json());
    }
    expect((await call(postUnit, op.jar, { id: horses.id, body: { code: 'Duman' } })).status).toBe(409);
    expect((await call(patchPool, op.jar, { id: horses.id, method: 'PATCH', body: { quantity: 10 } })).status).toBe(
      409,
    );
    expect(
      (await call(patchUnit, op.jar, { id: units[0].id, method: 'PATCH', body: { status: 'RETIRED' } })).status,
    ).toBe(200);
    const detail = await (await call(getPool, op.jar, { id: horses.id })).json();
    expect(detail.pool).toMatchObject({ quantity: 2, activeUnits: 2 });

    const { body: plain } = await pool(op.jar, { name: 'Boats', kind: 'Boat', quantity: 3 });
    expect((await call(postUnit, op.jar, { id: plain.id, body: { code: 'B1' } })).status).toBe(409);
  });

  it('stores unavailability in UTC from organization wall time and never exceeds the pool', async () => {
    const op = await operator(); // Europe/Istanbul
    const { body: atv } = await pool(op.jar, { name: 'ATV', kind: 'ATV', quantity: 5 });
    const first = await unavailable(op.jar, {
      poolId: atv.id,
      quantity: 3,
      startsAt: '2030-06-01T09:00',
      endsAt: '2030-06-01T12:00',
    });
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({
      startsAt: '2030-06-01T06:00:00.000Z',
      endsAt: '2030-06-01T09:00:00.000Z',
    });

    const tooMany = await unavailable(op.jar, {
      poolId: atv.id,
      quantity: 3,
      startsAt: '2030-06-01T11:00',
      endsAt: '2030-06-01T13:00',
    });
    expect(tooMany.status).toBe(409);
    expect(await tooMany.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT', available: 2 });
    // touching windows do not overlap
    expect(
      (
        await unavailable(op.jar, {
          poolId: atv.id,
          quantity: 5,
          startsAt: '2030-06-01T12:00',
          endsAt: '2030-06-01T13:00',
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await unavailable(op.jar, {
          poolId: atv.id,
          quantity: 1,
          startsAt: '2030-06-01T10:00',
          endsAt: '2030-06-01T09:00',
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await unavailable(op.jar, {
          poolId: atv.id,
          quantity: 1,
          startsAt: '2030-02-30T10:00',
          endsAt: '2030-03-01T09:00',
        })
      ).status,
    ).toBe(422);

    // the pool cannot shrink below what is already unavailable
    const shrink = await call(patchPool, op.jar, { id: atv.id, method: 'PATCH', body: { quantity: 4 } });
    expect(shrink.status).toBe(409);
    expect(await shrink.json()).toMatchObject({ reason: 'CAPACITY_CONFLICT', minimum: 5 });

    const windows = await (await call(listUnavailability, op.jar, { query: `poolId=${atv.id}` })).json();
    expect(windows.data).toHaveLength(2);
    expect((await call(deleteUnavailability, op.jar, { id: windows.data[1].id, method: 'DELETE' })).status).toBe(204);
    expect((await call(patchPool, op.jar, { id: atv.id, method: 'PATCH', body: { quantity: 4 } })).status).toBe(200);
  });

  it('blocks overlapping windows for one unit and retiring a unit that is still scheduled out', async () => {
    const op = await operator();
    const { body: boats } = await pool(op.jar, { name: 'Boats', kind: 'Boat', quantity: 0, tracksUnits: true });
    const unit = await (await call(postUnit, op.jar, { id: boats.id, body: { code: 'Mavi' } })).json();
    expect(
      (
        await unavailable(op.jar, {
          poolId: boats.id,
          unitId: unit.id,
          startsAt: '2030-07-01T08:00',
          endsAt: '2030-07-02T08:00',
          reason: 'BREAKDOWN',
        })
      ).status,
    ).toBe(201);
    const again = await unavailable(op.jar, {
      poolId: boats.id,
      unitId: unit.id,
      startsAt: '2030-07-01T20:00',
      endsAt: '2030-07-03T08:00',
    });
    expect(again.status).toBe(409);
    const retire = await call(patchUnit, op.jar, { id: unit.id, method: 'PATCH', body: { status: 'RETIRED' } });
    expect(retire.status).toBe(409);
    expect(await retire.json()).toMatchObject({ reason: 'UNIT_HAS_UNAVAILABILITY' });
  });

  it('serializes concurrent unavailability on one pool (never more than the quantity)', async () => {
    const op = await operator();
    const { body: atv } = await pool(op.jar, { name: 'ATV', kind: 'ATV', quantity: 5 });
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        unavailable(op.jar, { poolId: atv.id, quantity: 2, startsAt: '2030-08-01T09:00', endsAt: '2030-08-01T10:00' }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 201, 409, 409]);
    const total = await db().resourceUnavailability.aggregate({ where: { poolId: atv.id }, _sum: { quantity: true } });
    expect(total._sum.quantity).toBe(4);
  });

  it('isolates tenants', async () => {
    const a = await operator();
    const b = await operator();
    const { body: atv } = await pool(a.jar, { name: 'ATV', kind: 'ATV', quantity: 2, tracksUnits: true });
    const unit = await (await call(postUnit, a.jar, { id: atv.id, body: { code: 'A1' } })).json();
    expect((await call(getPool, b.jar, { id: atv.id })).status).toBe(404);
    expect((await call(patchPool, b.jar, { id: atv.id, method: 'PATCH', body: { name: 'Mine' } })).status).toBe(404);
    expect((await call(postUnit, b.jar, { id: atv.id, body: { code: 'B1' } })).status).toBe(404);
    expect((await call(patchUnit, b.jar, { id: unit.id, method: 'PATCH', body: { status: 'RETIRED' } })).status).toBe(
      404,
    );
    expect(
      (await unavailable(b.jar, { poolId: atv.id, startsAt: '2030-01-01T09:00', endsAt: '2030-01-01T10:00' })).status,
    ).toBe(404);
    expect((await (await call(listPools, b.jar)).json()).data).toEqual([]);
    expect((await call(getPool, a.jar, { id: 'not-a-uuid' })).status).toBe(404);
  });
});
