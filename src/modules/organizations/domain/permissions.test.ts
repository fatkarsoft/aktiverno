import { describe, expect, it } from 'vitest';
import { effectivePermissions, parseRoles, requiredCapability, rolePermissions, type Permission } from './permissions';

const can = (role: keyof typeof rolePermissions, permission: Permission) => rolePermissions[role].includes(permission);

describe('predefined roles (BUSINESS_RULES.md §2)', () => {
  it('only the owner manages the organization and billing', () => {
    expect(can('owner', 'organization:update')).toBe(true);
    expect(can('owner', 'billing:read')).toBe(true);
    for (const role of ['manager', 'reservationStaff', 'salesStaff', 'operationsStaff'] as const) {
      expect(can(role, 'organization:update')).toBe(false);
      expect(can(role, 'billing:read')).toBe(false);
    }
  });

  it('owners and managers manage members, partnerships and the catalogue; staff do not', () => {
    for (const permission of [
      'member:invite',
      'member:remove',
      'partnership:manage',
      'activity:manage',
      'audit:read',
    ] as const) {
      expect(can('owner', permission)).toBe(true);
      expect(can('manager', permission)).toBe(true);
      expect(can('reservationStaff', permission)).toBe(false);
      expect(can('salesStaff', permission)).toBe(false);
      expect(can('operationsStaff', permission)).toBe(false);
    }
  });

  it('matches the booking and operations columns', () => {
    expect(can('operationsStaff', 'booking:create')).toBe(false);
    expect(can('operationsStaff', 'booking:read')).toBe(true);
    expect(can('operationsStaff', 'booking:complete')).toBe(true);
    expect(can('salesStaff', 'booking:create')).toBe(true);
    expect(can('salesStaff', 'booking:complete')).toBe(false);
    expect(can('salesStaff', 'report:read')).toBe(false);
    expect(can('salesStaff', 'report:read-own')).toBe(true);
    expect(can('reservationStaff', 'resource:assign')).toBe(true);
  });
});

describe('capabilities (BR-ROL-02)', () => {
  it('operator-only permissions require OPERATOR', () => {
    expect(requiredCapability('activity:manage')).toBe('OPERATOR');
    expect(requiredCapability('booking:complete')).toBe('OPERATOR');
    expect(requiredCapability('activity:read')).toBeUndefined();
    expect(requiredCapability('booking:create')).toBeUndefined();
  });

  it('removes operator-only permissions for a partner-only organization', () => {
    const partner = effectivePermissions(['owner'], ['PARTNER']);
    expect(partner).toContain('booking:create');
    expect(partner).not.toContain('activity:manage');
    expect(effectivePermissions(['owner'], ['OPERATOR', 'PARTNER'])).toContain('activity:manage');
  });
});

describe('parseRoles', () => {
  it('reads comma-separated roles and drops unknown names', () => {
    expect(parseRoles('owner, salesStaff,admin,')).toEqual(['owner', 'salesStaff']);
  });
});
