# ADR-0016: Retire the Session / Per-Person Model from Code, API and Schema

## Status
Accepted (2026-12-10). Implements the follow-up of [ADR-0015](ADR-0015-one-activity-model-booking-numbers.md)
(SPR-013-T005, owner: "Olur başla Sprint 13'e"). Supersedes what remained of ADR-0011 in code.

## Context
ADR-0015 made every activity a resource-count booking for a fixed duration at the day's start times, but kept the
retired machinery (sessions, schedules, participant categories, booking lines, requirement modes, rental ranges,
per-activity policies) in the API, the schema and the tests. Dead paths cost reading time, keep tables that nothing
writes, and leave an API that accepts things the product no longer offers.

## Decision
- **Schema** (migration `20261210120000_retire_session_model`):
  - `activity` keeps `type`, `name`, `description`, `duration_minutes` (NOT NULL, default 60), `opening_hours` (NOT
    NULL, default `[]`), `status`. Booking mode/unit, preparation/buffer, rental limits, participant limits, session
    capacity, meeting point, requirements, confirmation mode and per-activity cut-offs/policy are dropped. Cut-offs and
    the cancellation policy are the organization's (`catalog_settings`, Q-05/Q-06).
  - `activity_pool` (one row per activity, unique `activity_id`) replaces `activity_resource_requirement`; the existing
    pool of each activity is copied over.
  - Dropped: `schedule`, `activity_session`, `participant_category`, `booking_line`, `booking.session_id`,
    `booking.seats`, `booking_change.session_id/seats/held_seats/lines` and the enums `booking_mode`, `booking_unit`,
    `confirmation_mode`, `requirement_mode`, `session_status`. Old bookings keep `units`/`participants` and prices.
- **Domain**: availability = `daySlots`/`slotAt` (opening hours stepped by the duration) + `freeUnits` of the pool;
  a booking allocates `units` of the activity's pool from start to end (no preparation/buffer).
- **API**:
  - `POST /activities` `{type, name}`; `PATCH /activities/{id}` `{type?, name?, description?, durationMinutes?
    (5–1440), openingHours?}`; `PUT /activities/{id}/pool` `{poolId | null}` (replaces `…/resource-requirements`).
  - Bookings, quotes and change requests take `{activityId, start, units}` (+ `participants`, required on create); the
    end follows from the duration. `start` must be one of the day's start times (422 `NOT_A_START_TIME`). An optional
    `end` (the end the caller was shown) must match, else 409 `SLOT_CHANGED` (the duration changed meanwhile).
  - A booking whose start stays (a new count only) keeps its own interval, and an approved change request applies the
    interval that was requested and held — even if the activity's hours or duration changed since. Edit availability
    shows that interval; for an agency's confirmed booking its own holds count only where they cover the whole slot
    (as the planner credits them, whatever their boundaries — older holds may be wider than the saved interval), while
    staff edits release them before re-planning. On an edit that keeps the start, an
    `end` must equal the saved end (409 `SLOT_CHANGED`); an `end` without a `start` is refused (422 `START_REQUIRED`). The saved start or count sent again is no change (no
    re-planning, no change request).
  - Availability: only `GET …/availability/slots?date[&bookingId]` (staff and agencies).
  - Removed: schedules, sessions, participant categories, session and rental availability endpoints, the worker's
    session roll-forward, the sessions page, the "today's sessions" dashboard panel and the time-slot part of the
    occupancy report (capacity is the pool; the pool report stays).
- **Tests**: the integration suite is rewritten on shared fixtures (`tests/integration/fixtures.ts`); session tests are
  removed, slot availability and shared-pool cases are covered.

## Consequences
- One model end to end; less code (≈ −3,000 lines) and a smaller API.
- Bringing per-person or fixed-session activities back would need a new ADR and new tables.
- Bookings made per person before ADR-0015 lose their category lines (only their counts and prices remain). Their
  people count is what is billed: it does not change alone (422 `PARTICIPANTS_BILLED`); a change of time needs a resource
  count (422 `UNITS_REQUIRED`), and moving to a resource count keeps the agreed total (the per-person rate is not reused
  per resource) until the provider enters a new price. An agency's conversion request on a confirmed booking leaves the
  billed people count on the request until approval (rejection or withdrawal keeps the booking as it was); approval
  without a new price keeps the agreed total when the booking had a per-person rate (a typed total needs a new price,
  422 `PRICE_REQUIRED`), and the edit form and approval panel offer that total, not the old rate.
