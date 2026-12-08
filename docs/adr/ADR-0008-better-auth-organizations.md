# ADR-0008: Better Auth Organization Plugin and Code-Defined Permissions

## Status
Proposed (2026-12-07) — to be validated by spike SPR-002-T001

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
