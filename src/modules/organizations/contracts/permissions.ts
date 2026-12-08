/**
 * Permission definitions only (no use cases), so infrastructure such as the Better Auth configuration can import
 * them without depending on organization use cases (avoids an import cycle with identity).
 */
export {
  ORGANIZATION_KINDS,
  ROLES,
  rolePermissions,
  statements,
  type OrganizationKind,
  type Permission,
  type Role,
} from '../domain/permissions';
