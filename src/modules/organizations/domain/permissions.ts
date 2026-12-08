/**
 * Aktiverno permissions and predefined roles (docs/BUSINESS_RULES.md §2, ADR-0008). Code checks permissions,
 * never role names (BR-ROL-01). Custom roles are out of scope for the MVP (Q-07, owner decision 2026-12-08).
 * Framework-independent: the Better Auth access-control registration is built from these definitions in infrastructure.
 */
export const statements = {
  organization: ['update'],
  billing: ['read'],
  member: ['invite', 'update', 'remove'],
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

const sharedWork: Permission[] = ['availability:read', 'booking:read'];
const bookingWrite: Permission[] = ['booking:create', 'booking:update', 'booking:cancel'];
const operationsWork: Permission[] = ['booking:complete', 'resource:assign', 'resource-unavailability:manage'];
const management: Permission[] = [
  'member:invite',
  'member:update',
  'member:remove',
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
  owner: ['organization:update', 'billing:read', ...management, ...sharedWork, ...bookingWrite, ...operationsWork],
  manager: [...management, ...sharedWork, ...bookingWrite, ...operationsWork],
  reservationStaff: ['activity:read', ...sharedWork, ...bookingWrite, ...operationsWork],
  salesStaff: ['activity:read', ...sharedWork, ...bookingWrite, 'report:read-own'],
  operationsStaff: ['activity:read', ...sharedWork, ...operationsWork],
};

/** Tenant kinds (ADR-0012): service providers (ATV, balloon…) and agencies that book from them. */
export const ORGANIZATION_KINDS = ['PROVIDER', 'AGENCY'] as const;
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];

/**
 * Kind an organization must be for a permission to apply (BR-ROL-02); undefined = any organization.
 * Provider-only: managing the catalogue, resources, schedules, prices and operations.
 */
export function requiredKind(permission: Permission): OrganizationKind | undefined {
  const [resource, action] = permission.split(':') as [Resource, string];
  if (
    ['activity', 'resource', 'resource-unavailability', 'schedule', 'pricing'].includes(resource) &&
    action !== 'read'
  ) {
    return 'PROVIDER';
  }
  if (permission === 'booking:complete') return 'PROVIDER';
  return undefined;
}

/** Effective permissions of a member: union of its roles' bundles, restricted by the organization's kind. */
export function effectivePermissions(roles: readonly Role[], kind: OrganizationKind): Permission[] {
  const granted = new Set(roles.flatMap((role) => rolePermissions[role]));
  return [...granted].filter((permission) => {
    const required = requiredKind(permission);
    return required === undefined || required === kind;
  });
}

/** Better Auth stores multiple roles comma-separated; unknown names are ignored (no implicit grants). */
export const parseRoles = (value: string): Role[] =>
  value
    .split(',')
    .map((role) => role.trim())
    .filter(isRole);
