# ADR-0008: Better Auth Organization Plugin and Code-Defined Permissions

## Status
Proposed (2026-12-07); **validated by spike SPR-002-T001 (2026-12-08)** — awaiting owner acceptance.
The capability restriction (`OPERATOR`/`PARTNER`) is **superseded by ADR-0012** (organization kinds `PROVIDER`/`AGENCY`).

## Context
Better Auth is approved. Its organization plugin provides organizations, members, invitations, active organization in session and an
access-control helper (`createAccessControl`) with roles as permission statements; dynamic (database) roles are also supported.
We must avoid duplicating identity/organization data and must keep business authorization separate from authentication.

## Decision
- Better Auth owns `user`, `session`, `account`, `verification`, `organization`, `member`, `invitation`.
- Business-specific organization data lives in `organization_profile` (1:1), owned by the `organizations` module.
- Permissions (`resource:action`) and predefined roles are defined in code (`src/modules/organizations/domain/permissions.ts`) and registered
  with Better Auth access control so both share one definition. Custom roles (Q-07) would use Better Auth dynamic access control later.
- The `organizations` contract exposes `authorize(ctx, permission, target?)`; business modules never call Better Auth directly.
- Active organization is read from the Better Auth session server-side.

## Alternatives
- Own organization/membership tables beside Better Auth users: rejected — duplication.
- Hardcoded role-name checks: rejected by requirements.

## Consequences
+ Less custom auth code, invitations and org switching out of the box.
− Coupling to Better Auth's schema; mitigated by isolating it behind `identity`/`organizations` contracts.
− Exact plugin capabilities and version must be verified in the spike before acceptance.

## Spike Result (SPR-002-T001, 2026-12-08)
`tests/spikes/better-auth-organization.test.ts` (Better Auth 1.7.30, in-memory adapter) confirms:
- Custom resources (`booking`, `activity`, `availability`, `report`) merged with `defaultStatements`, and custom roles
  (`owner`, `reservationStaff`, `operationsStaff`) created with `createAccessControl(...).newRole`.
- Invitation with a custom role, acceptance, `setActiveOrganization` → `session.activeOrganizationId`.
- `auth.api.hasPermission` grants/denies per role and per organization; a non-member cannot activate or query another organization.
- Schema generation works with `npx auth@1.7.30 generate` (Prisma); tables are then mapped to snake_case by hand.
Notes: Better Auth disables origin/CSRF checks when `NODE_ENV=test`; our config forces them on. The organization plugin itself is
enabled in Sprint 3 together with `organization_profile`.

## Implementation (SPR-003, 2026-12-08)
- Plugin enabled in `src/infrastructure/authentication/auth.ts` with the roles from `src/modules/organizations/domain/permissions.ts`
  (owner, manager, reservationStaff, salesStaff, operationsStaff); `creatorRole: owner`; `allowUserToCreateOrganization: false`.
- The plugin's HTTP endpoints (`/api/auth/organization/*`) are closed (404). Organizations are created and changed through `/api/v1`
  use cases so that profile, validation and audit happen in one transaction; the server calls the plugin API directly
  (e.g. `setActiveOrganization`). Membership is always re-validated: a stale or tampered `session.active_organization_id` falls back
  to the user's own first organization.
- Permission checks use the code-defined bundles (`authorize()` in the organizations contract), restricted by capabilities (BR-ROL-02).

