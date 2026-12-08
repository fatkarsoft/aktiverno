/**
 * Permission definitions only (no use cases), so infrastructure such as the Better Auth configuration can import
 * them without depending on organization use cases (avoids an import cycle with identity).
 */
export {
  CAPABILITIES,
  ROLES,
  rolePermissions,
  statements,
  type Capability,
  type Permission,
  type Role,
} from '../domain/permissions';
