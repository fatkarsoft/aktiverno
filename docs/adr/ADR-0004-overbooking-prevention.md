# ADR-0004: Overbooking Prevention with Pool Row Locks

## Status
Proposed (2026-12-07)

## Context
Multiple partners book the same resource pools concurrently. Pools are shared across activities; occupancy windows include preparation and
buffer times and may overlap partially. PostgreSQL is the source of truth; Redis must not be authoritative.

## Decision
Within one READ COMMITTED transaction: lock the session row, then lock all affected `resource_pool` rows with `SELECT … FOR UPDATE` in ID order,
load overlapping active allocations and unavailabilities, compute peak usage over the occupancy window in pure domain code, and insert
allocations only if capacity holds at every instant. All capacity-reducing writes take the same locks. Unit assignments are guarded by a
GiST exclusion constraint. Idempotency keys are stored in the same transaction. Proven by concurrency tests on real PostgreSQL.

## Alternatives
- SERIALIZABLE + retry: correct but retry storms and opaque failures under contention.
- Atomic counter on session (`UPDATE … WHERE booked + n <= cap`): correct only for single-session capacity, not shared pools/overlaps. Still used for the per-session cap.
- Time-bucket capacity rows: precision loss with arbitrary durations.
- Redis distributed locks: not authoritative; rejected.

## Consequences
+ Correct for shared pools and overlaps; deterministic lock order prevents deadlocks.
− Bookings on the same pool are serialized (acceptable at MVP scale; measure; advisory locks per pool/day as a fallback).
