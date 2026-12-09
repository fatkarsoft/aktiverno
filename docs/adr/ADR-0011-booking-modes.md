# ADR-0011: Two Booking Modes (Sessions and Time-Range Rentals) and a Per-Activity Booking Unit

## Status
Superseded by [ADR-0015](ADR-0015-one-activity-model-booking-numbers.md) (2026-12-10): every activity is now booked by
resource count for a fixed duration at the day's start times. Originally accepted by the owner (2026-12-08).

## Context
Q-02 asked whether capacity is only sold as fixed sessions. The owner's answer (2026-12-08): both must be possible.
- **Sessions**: the operator defines the time slots (e.g. balloon at sunrise, ATV tours 09:00 / 11:00, or hourly slots 13:00–14:00).
- **Time-range rental**: the customer or agency chooses start and end (e.g. ATVs from 13:20 to 14:50); the system checks that enough
  resources are free for that whole range.
The quantity chosen in a booking also depends on the activity: some activities are booked by **vehicle/resource count** (3 ATVs,
price per ATV), others by **participant count** (4 people, the system derives the vehicles).

## Decision
- `activity.booking_mode`: `SESSION` | `RENTAL`.
  - `SESSION`: bookings reference a session (schedules/materialized sessions, S5). Optional session cap (BR-CAP-03) still applies.
  - `RENTAL`: no session; a booking carries its own time range inside the activity's rental rules: opening hours per weekday,
    minimum/maximum duration, start-time step (e.g. every 15 minutes) and lead time. Preparation/buffer minutes extend the occupied range.
- `activity.booking_unit`: `PARTICIPANT` | `RESOURCE`.
  - `PARTICIPANT`: lines are participant categories (Adult, Child…); resources derive from requirements (FR-CAT-04).
  - `RESOURCE`: the booking quantity is a number of resources of the activity's primary pool (e.g. 3 ATVs); participants per resource
    are informational (optional max per resource). Price is per resource.
- Capacity is enforced identically for both modes: allocations per pool over a `tstzrange` (BR-CAP-01, ADR-0004). A rental is simply
  an allocation whose range is chosen by the customer instead of a session. Pools stay shared across activities and modes (BR-CAP-02).
- Booking/cancellation cut-offs are configurable data, not constants: organization defaults editable by users with `activity:manage`,
  overridable per activity (owner request, Q-05).

## Alternatives
- Sessions only (initial proposal): rejected by the owner — rentals with free start/end are a core use case (ATV).
- Model rentals as many tiny sessions (e.g. 15-minute slots): rejected — quantities across slots are hard to keep consistent and
  inflate the session table; range allocations already exist in the design.

## Consequences
+ One capacity invariant and locking strategy for both modes; ATV rentals and balloon sessions can share the same tooling.
− Availability for rentals is a range query (free quantity over time), not a per-session counter; needs a dedicated query and
  tests (S5/S6). Partner UI must support both a slot picker and a time-range picker.
