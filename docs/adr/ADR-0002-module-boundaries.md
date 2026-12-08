# ADR-0002: Module Boundaries; Reservations as One Consistency Boundary

## Status
Proposed (2026-12-07)

## Context
The initial list proposed separate `resources`, `scheduling` and `bookings` modules. The overbooking invariant (BR-CAP-01) needs pool
quantities, unavailability windows, session times and active allocations in one transaction. Capacity reductions must check bookings,
and bookings must check capacity — separate modules would create a cycle or cross-module transactions.

## Decision
Modules: `identity`, `organizations` (incl. authorization contract), `partnerships`, `catalog`, `pricing`, `reservations`
(resources, schedules, sessions, availability, bookings, allocations), `notifications`, `reporting`, `subscriptions`, `audit`, `platform-admin`.
Modules import each other only via `contracts/`. Cross-module writes use events via outbox, except `audit` and `outbox` which join the caller's transaction.
Activity resource requirements are owned by `reservations` (catalog has no knowledge of resources).
Finance is a future module.

## Alternatives
- Separate resources/scheduling/bookings with sagas: rejected — eventual consistency is unacceptable for overbooking.
- One big `core` module: rejected — loses boundaries for catalog, pricing, partnerships.

## Consequences
+ Invariant enforced locally and testably.
− `reservations` is the largest module; it is internally sub-foldered and must be kept cohesive.
