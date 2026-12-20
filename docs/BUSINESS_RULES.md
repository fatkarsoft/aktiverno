# Business Rules

Rules are **[PROPOSED]** until the product owner approves them. Items needing an owner decision reference open questions (§9).
Never implement around an open question by inventing a rule; implement the proposed default only after approval, behind configuration where noted.

## 1. Tenancy

- BR-TEN-01 Every business record belongs to exactly one owning organization (`organization_id`).
- BR-TEN-02 A booking is visible to the operator organization and, if present, the partner organization that created it. No other organization sees it.
- BR-TEN-03 Guest personal data on a booking is visible only to those two organizations (and platform admins under audited support access).
- BR-TEN-04 The active organization comes from the server-side session; any `organizationId` in a request body/path is validated against it.

## 2. Roles and Permissions (initial set)

| Permission group | Owner | Manager | Reservation Staff | Sales Staff | Operations Staff |
|---|---|---|---|---|---|
| organization:update, billing:read | ✓ | – | – | – | – |
| member:invite/update/remove | ✓ | ✓ | – | – | – |
| partnership:manage | ✓ | ✓ | – | – | – |
| activity/resource/schedule/pricing:manage | ✓ | ✓ | – | – | – |
| availability:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| booking:create/update/cancel | ✓ | ✓ | ✓ | ✓ | – |
| booking:read | ✓ | ✓ | ✓ | ✓ | ✓ |
| booking:complete/no-show, resource:assign, resource-unavailability:manage | ✓ | ✓ | ✓ | – | ✓ |
| report:read | ✓ | ✓ | – | own only | – |
| audit:read | ✓ | ✓ | – | – | – |

- BR-ROL-01 Roles are permission bundles; code checks permissions, never role names.
- BR-ROL-02 Permissions only apply where the organization's kind allows them (ADR-0012): catalogue, resource, schedule and pricing management and `booking:complete` require a `PROVIDER` (Organizasyon); an `AGENCY` (Acente) books and reads. Mismatch → 403 `KIND_REQUIRED`.
- BR-ROL-03 An organization always has at least one active Owner.
- BR-ROL-04 "Sales Staff — own only": sees reports for bookings they created. [ASSUMPTION]
- Platform Super Admin is a user-level flag, outside organization roles.

## 3. Tenant Kinds and Agency Access (ADR-0012; replaces partnerships)

- BR-PRT-01 Every tenant is either a `PROVIDER` (Organizasyon: ATV, balloon…) or an `AGENCY` (Acente). The kind is set by the platform administration at creation and cannot be changed by the tenant.
- BR-PRT-02 Agencies see and book every `ACTIVE` provider; there is no partnership step in the MVP (confirmed by the owner 2026-12-09; partnerships may come later on request). Agencies see only activities on sale and only the bookings they made themselves.
- BR-PRT-03 Agency bookings are always created `PENDING` (capacity held) and confirmed or rejected by the provider. The activity's confirmation mode applies only to the future direct-customer channel.
- BR-PRT-04 Tenants are created by the platform administration (no public sign-up). A user belongs to one organization for now; memberships stay many-to-many.
- BR-PRT-05 Locale is fixed: Turkish UI, `Europe/Istanbul`, `TRY`.

## 4. Capacity Model

**Current model (ADR-0015, owner decision 2026-12-10):** every activity sells one resource pool by unit count (e.g. 3 ATVs
for 5 people) for a fixed duration. A day's start times are the opening hours stepped by the duration (09:00–18:00,
60 min → 09:00, 10:00 … 17:00). For each start time the free units are `Q − peak(allocations of every activity using the
pool + unavailability)` over the booking (BR-CAP-01/02): 5 ATVs with 3 booked at 13:00 leaves 2 at 13:00. Vehicle and
people counts are both required; the price is per vehicle (ADR-0014). Sessions, participant categories, preparation/buffer
and per-activity booking/cancellation rules below are retired from the product and the code (ADR-0016).

Definitions:
- **Resource pool**: quantity `Q` of interchangeable resources (e.g. 20 ATVs). Optionally made of identifiable **units**.
- **Session**: a bookable occurrence of an activity with `start`, `end = start + duration`.
- **Occupancy window** of a session: `[start − preparationTime, end + bufferTime)`. Resources are occupied during this whole window.
- **Requirement**: how many pool resources a booking consumes, e.g. `per_participant × 1`, `per_booking × 1`, `ceil(participants / 2)`.
- **Capacity weight** of a participant category (e.g. Adult 1, Child 1, Infant 0).

Rules:
- BR-CAP-01 For every pool and every instant `t`: `Σ allocations overlapping t ≤ Q − unavailable(t)`. This is the core invariant.
- BR-CAP-02 Because pools are shared across activities and windows can overlap, availability is checked against all overlapping allocations of the pool, not only allocations of the same session.
- BR-CAP-03 A session may also have its own participant cap (guide/vehicle limit); both the session cap and all pool constraints must hold.
- BR-CAP-04 Capacity checks and allocation happen in one PostgreSQL transaction with pool-level locking (ADR-0004). Redis or realtime state is never consulted to accept a booking.
- BR-CAP-05 Unit-level assignment (specific ATV) is optional and must not exceed pool allocation; a unit cannot be assigned to two overlapping bookings (DB exclusion constraint).
- BR-CAP-06 Reducing capacity (pool quantity decrease, unavailability window, session cap decrease) that would violate BR-CAP-01 for existing active allocations is **rejected** with a conflict list. The operator must first move/cancel bookings or use an explicit "force" that marks affected bookings as `NEEDS_ATTENTION` (flag, not a state). [PENDING Q-09 — default: reject]
- BR-CAP-07 Partner allotments (reserved sub-capacity) are not in the proposed MVP. [PENDING Q-03]

### Sessions and schedules (S5)

- BR-SCH-01 Sessions of SESSION-mode activities are generated from plans (weekdays × start times within a validity period, Europe/Istanbul
  wall times; several plans per activity) for **90 days ahead** (owner decision 2026-12-08, Q-14); a background job rolls them forward
  hourly. Stand-alone sessions can be added within the same horizon.
- BR-SCH-02 Changing or deleting a plan only removes future **open** sessions **without bookings**; closed, cancelled or booked sessions stay.
- BR-SCH-03 A session that has started cannot be changed. `OPEN ↔ CLOSED`; `CANCELLED` is final; a session with bookings cannot be
  cancelled here (bulk-cancel flow, BR-BKG-11). A session cap below the booked seats is rejected (BR-CAP-06).
- BR-SCH-04 A new activity duration moves the end of future sessions without bookings; sessions with bookings keep their times.

### Availability (S5)

- BR-AVL-01 Free units of a pool for a range = quantity − (unavailable + allocated) at the busiest instant of the **occupied** range
  (start − preparation … end + buffer). Archived pools count as 0.
- BR-AVL-02 Sellable amount: activities booked by people → min over PER_PARTICIPANT (free ÷ quantity) and PER_GROUP
  (free ÷ quantity × group size); by resource count → PER_UNIT (free ÷ quantity); an unmet PER_BOOKING requirement makes it 0.
  Sessions additionally respect their cap minus booked seats.
- BR-AVL-03 A session is bookable when the activity is ACTIVE, the session OPEN, its start after the booking cut-off and
  something remains. A rental range must also fit one opening range of that day, the minimum/maximum duration and the start step,
  and lie within the 90-day horizon.

## 5. Booking State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING: create (requiresConfirmation = true)
    [*] --> CONFIRMED: create (auto-confirm)
    PENDING --> CONFIRMED: operator confirms
    PENDING --> CANCELLED: operator rejects / partner cancels / hold expires
    CONFIRMED --> CANCELLED: cancel (policy)
    CONFIRMED --> COMPLETED: after session start
    CONFIRMED --> NO_SHOW: after session start
    COMPLETED --> [*]
    NO_SHOW --> [*]
    CANCELLED --> [*]
```

- BR-BKG-01 Statuses: `PENDING`, `CONFIRMED`, `CANCELLED`, `COMPLETED`, `NO_SHOW`. `CANCELLED`, `COMPLETED`, `NO_SHOW` are terminal.
- BR-BKG-02 **DECIDED 2026-12-08:** bookings entered by the provider's staff are `CONFIRMED` at once; agency bookings always start
  `PENDING` and are approved by the provider (S7).
- BR-BKG-03 `PENDING` bookings **hold capacity**. If not confirmed within the hold period (default 24 h, or before cut-off, whichever is earlier) they become `CANCELLED` with reason `EXPIRED`. [DECIDED 2026-12-08: 24 h hold; implemented S7: `hold_expires_at`, worker job every minute, the provider cannot confirm after the deadline (409 `HOLD_EXPIRED`); cancellations record `cancel_source`]
- BR-BKG-04 Only `PENDING` and `CONFIRMED` bookings hold capacity ("active allocations").
- BR-BKG-05 `COMPLETED`/`NO_SHOW` only on or after the session start; by provider roles with `booking:complete`. Only staff mark them; there is no automatic completion (owner decision 2026-12-09, implemented S8). A no-show releases the booking's places for the rest of its slot; a completed booking keeps them until its end.
- BR-BKG-06 Modification is allowed only for `PENDING`/`CONFIRMED` bookings before their start (agencies: see BR-BKG-08). A modification is one transaction: release old allocation, allocate new; if the new allocation fails, nothing changes. The price is recalculated for the new day and amounts; a manual total is reset unless staff set it again (owner decision 2026-12-09, implemented S8).
- BR-BKG-14 (S8, owner decision 2026-12-09) An agency's change of time or amounts on a **confirmed** booking is a change request: the new places are held next to the current ones for 24 h (or until the cut-off); the provider approves (the booking moves, at the prices shown to the agency) or rejects (the booking stays as it was). One open change request per booking; the agency may withdraw it; lapsed requests expire (worker); a request lapses at the latest when the current booking starts and cannot be approved after that. On a pending request the change applies at once and the request stays pending with its original deadline. Guest details change directly. Specific unit assignment is not needed for now (owner decision 2026-12-09).
- BR-NTF-01 (S9) For agency bookings, the other party is emailed (Turkish): the provider's members with `booking:update` on a new request, a change request and an agency cancellation; the agency's members with `booking:update` on confirmation, rejection, expiry, provider cancellation, provider modification or price change and change decisions/expiry. Direct bookings send no email; the person who acted is not mailed. Emails contain no guest data and describe the booking as it was at the time of the action (snapshot in the event).
- BR-NTF-02 (S9) Screens refresh when bookings or availability change (Pubb realtime, ADR-0010); without a live connection they poll every 60 s, and they catch up whenever a subscription (re)starts; the booking form refetches its times on any availability change of the provider (activities can share resource pools). PostgreSQL stays authoritative.
- BR-BKG-07 Cancellation releases capacity immediately. Cancellation fees/penalties are recorded as data only (no payment processing in MVP). [PENDING Q-06]
- BR-BKG-08 Agencies may cancel their own bookings: a pending request until the start, a confirmed booking until the activity's cancellation cut-off (organization default 24 h); after that only the provider may. The same cut-off applies to an agency's change of a confirmed booking (S8). [DECIDED with Q-05; implemented S7/S8]
- BR-BKG-09 Every state change is recorded with actor and reason (audit log, target `booking`; S6).
- BR-BKG-12 (S6) Customer data ("Müşteri", formerly lead guest): name and phone required; the phone must be a valid
  Turkish number (any common spelling) or an international number with a country code, and is stored one way
  (`+90 555 111 22 33`, otherwise `+<digits>`; `src/shared/phone.ts`). Optional booking description ("Randevu açıklaması",
  the `notes` field). Transfer: an optional switch; with a transfer the pick-up place is required (one text field), without
  one no place is kept (owner 2026-12-20). The earlier hotel/pickup and agency-reference fields were removed on 2026-12-17.
- BR-BKG-15 (owner 2026-12-20) ATV riders: on activities whose type is "ATV", N vehicles carry 2N or 2N − 1 people (two
  riders per vehicle, at most one vehicle with a single rider); more or fewer is refused (422 `PARTICIPANTS_PER_VEHICLE`)
  on create, edit and change requests. Other activity types keep a free people count.
- BR-BKG-13 (ADR-0014, 2026-12-09) The provider enters each booking's price: per resource (e.g. per ATV) or per person, and/or a
  total (total = unit price × count unless typed). Own bookings need it at creation; agency requests carry none until the
  provider confirms them, which needs a price; the agency sees the price only once confirmed.
- BR-BKG-10 Each create/modify/cancel request carries an `Idempotency-Key`; repeating the same key with the same payload returns the original result; same key with different payload → `422`.
- BR-BKG-11 Bookings on a cancelled session: session cancellation requires the operator to choose to cancel all its active bookings (with reason) in the same operation. [PENDING Q-09]
- BR-BKG-12 Optimistic concurrency on booking updates via a `version` field (`If-Match`/ETag) to avoid lost updates between two staff members.

## 6. Pricing

- BR-PRC-01 Prices are integers in minor units with an ISO 4217 currency.
- BR-PRC-02 A booking stores the price the provider entered; nothing else changes it afterwards except the provider.
- BR-PRC-03 (ADR-0014) No price lists: prices differ per customer and per agency, so the provider prices each booking.
  A price per resource / per person follows a changed count; a typed total stays. Approving an agency change takes a
  new price or applies the price per unit to the new count (a booking priced by total needs a new price).
- BR-PRC-05 (ADR-0014) Agencies never see a price before the provider confirms their request; bookings by resource count
  record the number of people too (required; no rule between people and resources).
- BR-PRC-04 Multi-currency: price list currency fixed per list; no FX conversion in MVP. [ASSUMPTION]
- BR-PRC-06 (ADR-0018, 2026-12-20) Price definitions ("Fiyat Tanım"): a provider may keep one price per resource for each
  agency × activity. It is only offered as the price when confirming that agency's request; the provider can change it
  there, and the booking keeps what was confirmed. Agencies never see definitions; editing needs `pricing:manage`.

## 7. Time

- BR-TIM-01 Store all instants in UTC (`timestamptz`). Sessions are defined in the operator's IANA time zone; recurrence is expanded in that zone (DST-safe for international operators).
- BR-TIM-02 Cut-off and hold expirations are evaluated on the server clock.

## 8. Edge Cases to Cover (tests required)

1. Two partners book the last 3 seats simultaneously → exactly one succeeds.
2. 1h and 2h horse rides sharing one pool with overlapping windows.
3. Buffer time makes back-to-back sessions conflict for the same resources.
4. Maintenance window added on a pool with existing bookings (BR-CAP-06).
5. Modify booking from session A to full session B → booking unchanged on A.
6. Modify increasing participants on the same session when only part of the increase fits → rejected, unchanged.
7. Retried request with same idempotency key after network timeout → no duplicate.
8. Partnership suspended while partner has the booking form open → booking rejected server-side.
9. Partner tries to read another partner's booking by ID → 404 (not 403, to avoid enumeration).
10. Operator changes activity duration after bookings exist → existing sessions keep their snapshot times. [ASSUMPTION]
11. Infant with capacity weight 0 and `per_participant` requirement → consumes no resource. [ASSUMPTION]
12. Pending hold expiry running concurrently with confirmation → exactly one wins.
13. Session in a DST transition day for a non-Turkey operator.

## 9. Open Business Questions

| ID | Question | Proposed default |
|---|---|---|
| Q-01 | Do partner bookings need operator approval (PENDING) or are they instantly confirmed? Do pending bookings hold capacity and for how long? | **DECIDED 2026-12-08:** agency bookings always PENDING until the provider approves (24 h hold, capacity held); provider staff bookings CONFIRMED. |
| Q-02 | Is capacity always "seat-based" per session, or do operators also sell resources by duration (e.g. rent ATV for 3 h, any start time)? | **DECIDED 2026-12-08:** both — per activity `SESSION` (operator-defined slots) or `RENTAL` (customer-chosen start/end); booking unit per activity: participants or resources (ADR-0011). |
| Q-03 | Do operators allocate fixed allotments/quotas per partner (common with agencies)? | Not in MVP; shared pool for all partners. |
| Q-04 | How do partner prices work: net contract price per partner, discount %, or commission-based? Who sees which price? | **DECIDED 2026-12-09 (ADR-0014):** no price lists; the provider enters the price on each booking (per resource / per person or a total); agencies see it only after confirmation. |
| Q-05 | Default cut-off times for partner booking / modification / cancellation? | **DECIDED 2026-12-08:** configurable in the UI by the owner/authorized users: organization defaults (initially booking cut-off 60 min, cancellation cut-off 24 h), overridable per activity. |
| Q-06 | Cancellation fees / no-show charges: just recorded, or enforced? | **DECIDED 2026-12-08:** record policy text and fee only; not enforced or charged. |
| Q-07 | Are custom roles per organization required in MVP? | **DECIDED 2026-12-08:** No; predefined roles only. |
| Q-08 | Are branches (multiple locations per operator) required in MVP? | **DECIDED 2026-12-08:** not in MVP; single location per operator. |
| Q-09 | On capacity reduction or session cancellation with existing bookings: reject, or force with notification? | Reject by default; explicit bulk-cancel flow for session cancellation. |
| Q-10 | When a partnership is suspended/terminated, what happens to existing future bookings? | Remain valid; operator decides. |
| Q-11 | Can any organization self-enable OPERATOR/PARTNER, or does a platform admin approve? | **DECIDED 2026-12-08:** Self-service, admin can suspend. |
| Q-12 | Subscription plans: names, limits (users, activities, bookings), trial, billing provider? | **DECIDED 2026-12-08:** None for now; later manual plan assignment by admin (Sprint 11), no billing integration. |
| Q-13 | May platform admins view tenant booking/guest data for support? | Only via audited "support access" with reason — implemented S11 (ADR-0013): 30–120 min, read-only, visible to the tenant. |
| Q-14 | How far in advance can sessions be booked (booking horizon)? | **DECIDED 2026-12-08:** 3 months (90 days); sessions generated 90 days ahead. |
| Q-15 | What guest data must be collected (name, phone, nationality, passport, hotel room, age, weight for balloons)? | **DECIDED 2026-12-08:** lead guest name + phone required; hotel/pickup, notes optional. **Changed 2026-12-17:** hotel/pickup and agency reference removed; notes only. |
| Q-16 | Do partners pay operators through the platform? Any need for current-account (cari) tracking in MVP? | No payments; receivable report only. |
| Q-17 | Pickup/transfer (hotel pickup times, vehicles) — part of MVP? | No: the pickup field was removed on 2026-12-17; pickup details go into the notes. |
| Q-18 | Which currencies must be supported at launch? | TRY, EUR, USD. |

## Reporting (S12, owner decisions 2026-12-09)

- BR-RPT-01 Amounts belong to the **activity day** (booking start, Europe/Istanbul), not the day the booking was made.
- BR-RPT-02 Revenue: confirmed bookings are **expected**, completed ones **realized**; pending, cancelled and no-show
  bookings are counted but carry no revenue.
- BR-RPT-03 Time-slot occupancy = seats of confirmed, completed and no-show bookings ÷ session capacity (sessions without
  a capacity have no rate). Resource occupancy = the daily peak of resources in use at the same time ÷ pool quantity.
- BR-RPT-04 `report:read` sees the whole organization; `report:read-own` (sales staff) only the bookings they entered.
  Providers do not see agency staff names: agency entries form one "agency requests" group.

