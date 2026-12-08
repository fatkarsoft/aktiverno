# ADR-0003: Shared Database with Row-Level Tenancy

## Status
Proposed (2026-12-07)

## Context
Multi-tenant B2B SaaS; bookings intrinsically involve two tenants (operator and partner). Expected tenant count is in the hundreds.
Schema-per-tenant must not be introduced without justification.

## Decision
One PostgreSQL database and schema. Every tenant-owned row has `organization_id`; bookings additionally have `partner_organization_id`.
Tenant filtering is enforced in application repositories using the server-side `RequestContext`, verified by a Prisma extension in tests
and by a tenant-isolation API test suite. PostgreSQL RLS is deferred (TD-013).

## Alternatives
- Schema-per-tenant / database-per-tenant: rejected — migration cost, connection overhead, cross-tenant bookings become awkward.
- RLS from day one: deferred — adds complexity with Prisma pooling; reconsider as defense-in-depth.

## Consequences
+ Simple operations and migrations; cross-tenant relationships are natural.
− A missing filter is a data leak → mandatory isolation tests and code review checklist.
