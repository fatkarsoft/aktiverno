/**
 * Aktiverno permissions and predefined roles (docs/BUSINESS_RULES.md §2, ADR-0008). Code checks permissions,
 * never role names (BR-ROL-01). Custom roles are out of scope for the MVP (Q-07, owner decision 2026-12-08).
 * Framework-independent: the Better Auth access-control registration is built from these definitions in infrastructure.
 */
export const statements = {
  organization: ['update'],
  billing: ['read'],
  member: ['invite', 'update', 'remove'],
  partnership: ['read', 'manage'],
  activity: ['read', 'manage'],
  resource: ['manage', 'assign'],
  'resource-unavailability': ['manage'],
  schedule: ['manage'],
  pricing: ['manage'],
  availability: ['read'],
  booking: ['create', 'read', 'update', 'cancel', 'complete'],
  report: ['read', 'read-own'],
  audit: ['read'],
} as const satisfies Record<string, readonly string[]>;

export type Resource = keyof typeof statements;
export type Permission = { [R in Resource]: `${R}:${(typeof statements)[R][number]}` }[Resource];

export const ROLES = ['owner', 'manager', 'reservationStaff', 'salesStaff', 'operationsStaff'] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value);

const operatorAndPartnerWork: Permission[] = ['availability:read', 'booking:read'];
const bookingWrite: Permission[] = ['booking:create', 'booking:update', 'booking:cancel'];
const operationsWork: Permission[] = ['booking:complete', 'resource:assign', 'resource-unavailability:manage'];
const management: Permission[] = [
  'member:invite',
  'member:update',
  'member:remove',
  'partnership:read',
  'partnership:manage',
  'activity:read',
  'activity:manage',
  'resource:manage',
  'schedule:manage',
  'pricing:manage',
  'report:read',
  'audit:read',
];

/** Permission bundles of the predefined roles (BUSINESS_RULES.md §2 table). */
export const rolePermissions: Record<Role, readonly Permission[]> = {
  owner: [
    'organization:update',
    'billing:read',
    ...management,
    ...operatorAndPartnerWork,
    ...bookingWrite,
    ...operationsWork,
  ],
  manager: [...management, ...operatorAndPartnerWork, ...bookingWrite, ...operationsWork],
  reservationStaff: ['activity:read', ...operatorAndPartnerWork, ...bookingWrite, ...operationsWork],
  salesStaff: ['activity:read', ...operatorAndPartnerWork, ...bookingWrite, 'report:read-own'],
  operationsStaff: ['activity:read', ...operatorAndPartnerWork, ...operationsWork],
};

export const CAPABILITIES = ['OPERATOR', 'PARTNER'] as const;
export type Capability = (typeof CAPABILITIES)[number];

/**
 * Capability an organization must have for a permission to apply (BR-ROL-02); undefined = any organization.
 * Operator-only: managing the catalogue, resources, schedules, prices and operations.
 */
export function requiredCapability(permission: Permission): Capability | undefined {
  const [resource, action] = permission.split(':') as [Resource, string];
  if (
    ['activity', 'resource', 'resource-unavailability', 'schedule', 'pricing'].includes(resource) &&
    action !== 'read'
  ) {
    return 'OPERATOR';
  }
  if (permission === 'booking:complete') return 'OPERATOR';
  return undefined;
}

/** Effective permissions of a member: union of its roles' bundles, restricted by the organization's capabilities. */
export function effectivePermissions(roles: readonly Role[], capabilities: readonly Capability[]): Permission[] {
  const granted = new Set(roles.flatMap((role) => rolePermissions[role]));
  return [...granted].filter((permission) => {
    const capability = requiredCapability(permission);
    return capability === undefined || capabilities.includes(capability);
  });
}

/** Better Auth stores multiple roles comma-separated; unknown names are ignored (no implicit grants). */
export const parseRoles = (value: string): Role[] =>
  value
    .split(',')
    .map((role) => role.trim())
    .filter(isRole);
