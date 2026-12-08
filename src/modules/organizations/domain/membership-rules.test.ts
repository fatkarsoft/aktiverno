import { describe, expect, it } from 'vitest';
import { checkRoleChange } from './membership-rules';

describe('checkRoleChange', () => {
  it('lets owners and managers manage non-owner members', () => {
    expect(
      checkRoleChange({
        actorRoles: ['manager'],
        targetCurrentRole: 'salesStaff',
        targetNewRole: 'manager',
        ownerCount: 1,
      }),
    ).toBeNull();
    expect(
      checkRoleChange({
        actorRoles: ['manager'],
        targetCurrentRole: null,
        targetNewRole: 'operationsStaff',
        ownerCount: 1,
      }),
    ).toBeNull();
    expect(
      checkRoleChange({ actorRoles: ['owner'], targetCurrentRole: 'manager', targetNewRole: null, ownerCount: 1 }),
    ).toBeNull();
  });

  it('reserves the owner role to owners', () => {
    expect(
      checkRoleChange({ actorRoles: ['manager'], targetCurrentRole: null, targetNewRole: 'owner', ownerCount: 1 }),
    ).toBe('OWNER_ROLE_RESERVED');
    expect(
      checkRoleChange({ actorRoles: ['manager'], targetCurrentRole: 'owner', targetNewRole: null, ownerCount: 2 }),
    ).toBe('OWNER_ROLE_RESERVED');
    expect(
      checkRoleChange({ actorRoles: ['owner'], targetCurrentRole: 'manager', targetNewRole: 'owner', ownerCount: 1 }),
    ).toBeNull();
  });

  it('never removes or demotes the last owner', () => {
    expect(
      checkRoleChange({ actorRoles: ['owner'], targetCurrentRole: 'owner', targetNewRole: 'manager', ownerCount: 1 }),
    ).toBe('LAST_OWNER');
    expect(
      checkRoleChange({ actorRoles: ['owner'], targetCurrentRole: 'owner', targetNewRole: null, ownerCount: 1 }),
    ).toBe('LAST_OWNER');
    expect(
      checkRoleChange({ actorRoles: ['owner'], targetCurrentRole: 'owner', targetNewRole: null, ownerCount: 2 }),
    ).toBeNull();
  });
});
