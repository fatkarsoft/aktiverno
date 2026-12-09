# ADR-0015: One Activity Model (Resources × Fixed Duration at the Day's Start Times) and Plain Booking Numbers

## Status
Accepted by the owner (2026-12-10). Supersedes the two booking modes and the per-activity booking unit of ADR-0011
(sessions, free time ranges, booking by participant count) and the `RZ7K-4M2Q` style reference of FR-BKG-10.

## Context
Operators found the activity setup too detailed. ATV operators always sell by vehicle count while the booking party also
gives the number of people. They do not need to choose between fixed sessions and free rentals, nor between booking by
people and by vehicles. Meeting point, requirements, preparation/buffer, capacity limits and the activity's booking and
cancellation rules were not used. When something goes wrong, people refer to a booking by a number on the phone, so a
plain number is easier than a code.

Owner decisions (2026-12-10):
- The simple model applies to **all** activities.
- Start times of a day = the opening hours stepped by the booking duration (e.g. open 09:00–18:00, 60 minutes →
  09:00, 10:00 … 17:00).
- Booking numbers form **one sequence across the platform** (1001, 1002 …).

## Decision
- **Activity** = type, name, description, booking duration (minutes, at most one day), opening hours per weekday and the
  one resource pool it sells (`PER_UNIT`, one resource per booked unit). New activities open daily 09:00–18:00.
  Stored as `booking_mode = RENTAL`, `booking_unit = RESOURCE` with `rental_min = rental_max = rental_step = duration`,
  so the existing rental checks (BR-CAP-01, ADR-0004) apply unchanged.
- **Availability**: `GET /activities/{id}/availability/slots?date=` (agencies: `…/providers/{providerId}/activities/{id}/
  availability/slots`) lists the day's start times with the resources free for the whole booking. Bookings of every
  activity using the same pool and maintenance windows count: with 5 ATVs and 3 booked at 13:00, 13:00 shows 2.
  Times past the booking cut-off are not offered; the booking itself re-checks everything under locks. When editing a
  booking, `bookingId` (one the caller can see, else 404) counts that booking's own vehicles as free. Invalid calendar
  dates are refused (422).
- **Booking** = date, start time from that list, vehicle count and people count (both required), guest data. Price per
  vehicle, entered by the provider (ADR-0014).
- **Booking number**: `booking.number`, an integer from the platform-wide sequence `booking_number_seq` (starting at
  1001), unique. It replaces `booking.reference`. Lists and the quick search find a booking by its exact number
  (`1042` or `#1042`). A number is guessable, so it grants nothing: every read stays scoped to the caller's
  organization (provider) or agency, and someone else's booking is "not found" (404), never "forbidden".
- **Removed from the UI**: booking mode/unit choice, participant categories, sessions and schedules, meeting point,
  requirements, preparation/buffer, capacity section, per-activity booking/cancellation rules, requirement modes and
  quantities. The organization-wide booking cut-off and cancellation defaults (catalog settings) still apply.
- **Migration** (`20261210090000_simple_activities`): numbers existing bookings in creation order; converts every activity
  (duration kept or taken from the old minimum rental, default 60; missing opening hours → daily 09:00–18:00; hidden
  fields cleared); keeps one pool per activity (the sold pool, else the first per-person/group pool) as `PER_UNIT` × 1;
  active activities left without a pool become drafts; closes open change requests made under the per-person model as
  expired (releasing what they hold — they could not be approved under the new model); deletes participant categories, schedules and sessions no booking
  points at. Existing bookings keep their own data (old per-person bookings still show their per-person price).

## Consequences
- Setup is one screen: name, duration, hours, pool. Agencies and staff pick a free start time instead of typing times.
- The session engine (schedules, sessions, session availability, booking by participant categories) is no longer
  reachable from the UI. Its API and code stay for now: the integration suite still exercises them and historical
  bookings point at sessions. `bookingMode`/`bookingUnit` on `POST /activities` are optional and default to the one
  model. Removing that code and its tests is a follow-up task (SPR-013-T005).
- Booking numbers reveal roughly how many bookings the platform has taken; accepted by the owner for easier support.
