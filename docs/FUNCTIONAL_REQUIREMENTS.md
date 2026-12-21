# Functional Requirements

IDs: `FR-<AREA>-<NN>`. Status: all **[PROPOSED]** unless marked. Business rules referenced as `BR-*` (see BUSINESS_RULES.md).

## IAM — Identity and Access

| ID | Requirement |
|---|---|
| FR-IAM-01 | Users sign in with email + password. There is no public registration (ADR-0012): accounts are created by the platform administration or an organization owner/manager, and the user chooses a password through a one-time set-password link. |
| FR-IAM-02 | Password reset via time-limited email link. |
| FR-IAM-03 | Session-based auth for web (HTTP-only secure cookies). Bearer-token auth for future mobile/API clients (TD-006). |
| FR-IAM-04 | A user can belong to multiple organizations and switch the active organization. The active organization is stored server-side in the session. |
| FR-IAM-05 | Users can sign out of the current session and all sessions. |
| FR-IAM-06 | Platform administrators are flagged at user level (not via an organization role). |

## ORG — Organizations and Members

| ID | Requirement |
|---|---|
| FR-ORG-01 | The platform administration creates an organization (provider) or agency together with its first user, who becomes its Owner (ADR-0012). |
| FR-ORG-02 | Organization profile: legal name, display name, slug, country, time zone (IANA), default currency, default locale, contact data (tax number removed 2026-12-20). |
| FR-ORG-03 | Capabilities: `OPERATOR`, `PARTNER` (one or both). Self-selected by the organization; a platform admin can suspend (Q-11, decided). |
| FR-ORG-04 | Owners/managers add people with name, email and role; the person gets a set-password link (7 days). One organization per user for now; the model allows several. |
| FR-ORG-05 | Members can be assigned roles, suspended or removed. The last Owner cannot be removed or demoted. |
| FR-ORG-06 | Branches: an operator may define branches (locations) and scope activities/resources/members to branches. [PENDING Q-08: MVP or later] |

## AUTHZ — Roles and Permissions

| ID | Requirement |
|---|---|
| FR-AUTHZ-01 | Authorization is permission-based (`resource:action`, e.g. `booking:create`). Roles are named sets of permissions. |
| FR-AUTHZ-02 | Predefined roles: Owner, Manager, Reservation Staff, Sales Staff, Operations Staff (see BUSINESS_RULES §2). |
| FR-AUTHZ-03 | Custom roles per organization. [PENDING Q-07] |
| FR-AUTHZ-04 | Permission checks run server-side for every API call and server action. UI hides unavailable actions but is not the enforcement point. |

## PRT — Partnerships

| ID | Requirement |
|---|---|
| FR-PRT-01 | An operator invites an existing partner organization (by slug/email) or invites by email to register. |
| FR-PRT-02 | The partner accepts or rejects. States: `INVITED → ACTIVE → SUSPENDED ↔ ACTIVE → TERMINATED`. |
| FR-PRT-03 | Operator controls which activities a partner may sell (all or a selected list). |
| FR-PRT-04 | Operator assigns a price list to the partner (FR-PRC-03). |
| FR-PRT-05 | Optional per-partner allotment (reserved capacity) per activity/session. [PENDING Q-03] |
| FR-PRT-06 | Suspending/terminating a partnership blocks new bookings and modifications by that partner; existing bookings remain (BR-PRT-03). |

## CAT — Activity Catalog

| ID | Requirement |
|---|---|
| FR-CAT-01 | Operators define activity types freely (no hardcoded types). Optional platform-level templates (ATV, Horse riding, …) for quick setup. |
| FR-CAT-02 | Activity (ADR-0016): type, name, description, booking duration (≤ 1 day), opening hours per weekday, status (`DRAFT`, `ACTIVE`, `ARCHIVED`). Booked by resource count; the booking party also gives the people count. |
| FR-CAT-03 | ~~Participant categories~~ — retired (ADR-0015/0016): bookings count resources and people, not categories. |
| FR-CAT-04 | The resource pool an activity sells: one resource per booked unit (ADR-0016). |
| FR-CAT-05 | ~~Session-level cap~~ — retired (ADR-0016): capacity is the pool. |

## RES — Resources and Capacity

| ID | Requirement |
|---|---|
| FR-RES-01 | Resource pool: named, typed group with a quantity (e.g. "ATV Single" × 20). |
| FR-RES-02 | Individually identifiable resource units inside a pool (e.g. plate number, horse name) — optional per pool. |
| FR-RES-03 | Unavailability windows (maintenance, breakdown, other) for a unit or a quantity of a pool, with time range and reason. |
| FR-RES-04 | Pools can be shared by multiple activities (e.g. same horses for 1h and 2h rides). |
| FR-RES-05 | Capacity reduction (quantity decrease or unavailability) that conflicts with existing bookings is rejected or produces an explicit conflict list; never silently invalidates bookings (BR-CAP-06). |

## SCH — Scheduling

| ID | Requirement |
|---|---|
| FR-SCH-01 | Start times of a day = the activity's opening ranges stepped by its duration (e.g. 09:00–18:00, 60 min → 09:00 … 17:00), owner decision 2026-12-10 (ADR-0015). Sessions and schedules are retired (ADR-0016). |
| FR-SCH-02 | Bookable up to 90 days ahead (owner decision 2026-12-08), from today on. |
| FR-SCH-03 | A time is taken off sale by maintenance windows on the pool or by changing the opening hours. |
| FR-SCH-04 | Booking cut-off per organization (default 60 minutes before the start; Q-05). |

## AVL — Availability

| ID | Requirement |
|---|---|
| FR-AVL-01 | Query availability by activity and day: per start time the resources of the pool free for the whole booking (bookings of every activity on the pool and maintenance count) and bookable status. |
| FR-AVL-02 | Availability is computed from PostgreSQL (optionally cached briefly; cache is never used to accept a booking). |
| FR-AVL-03 | Agencies see availability of activities on sale at active providers (ADR-0012), without booking details. |
| FR-AVL-04 | Clients are notified via Pubb private organization channels to refetch availability after changes; refetch on reconnect; slow polling fallback. |

## BKG — Bookings

| ID | Requirement |
|---|---|
| FR-BKG-01 | Create booking: activity, start time, resource count, people count, customer name and validated phone, transfer switch with pick-up place, booking description (BR-BKG-12/15). Optional `Idempotency-Key`. |
| FR-BKG-01a | Transfer bookings (pending or confirmed): "WhatsApp ile gönder" (with the WhatsApp mark) on the web and mobile detail, for the provider only (owner 2026-12-21; agencies do not see it), opens WhatsApp with the customer details (number, activity, date and time, customer, phone, pick-up place, vehicles, people, description) and no recipient; the sender picks the driver or transfer company and sends from their own WhatsApp (wa.me link, no API, no cost; owner decision 2026-12-20). |
| FR-BKG-02 | Capacity is allocated atomically within the creating transaction; insufficient capacity returns a `409 capacity-exceeded` problem. |
| FR-BKG-03 | Booking states and transitions per BR-BKG (state machine). |
| FR-BKG-04 | Modify: change start time, resource count, people, guest data. Capacity release and re-allocation are atomic. |
| FR-BKG-05 | Cancel: by partner (within policy) or operator; capacity released per BR-BKG-07. Cancellation reason stored. |
| FR-BKG-06 | Operator marks bookings Completed or No-show after the start. |
| FR-BKG-07 | Operator-created direct bookings (walk-ins, own sales) without a partner. |
| FR-BKG-08 | Optional resource-unit assignment (which ATV/horse) by operations staff; unit double-assignment prevented by DB constraint. |
| FR-BKG-09 | Booking history (who changed what, when) visible to both sides of the booking. |
| FR-BKG-10 | Booking number: a plain integer from one platform-wide sequence (e.g. 1042), unique; looking it up never crosses tenants (ADR-0015). |

## PRC — Pricing

| ID | Requirement |
|---|---|
| FR-PRC-01 | ~~Base price per activity per participant category~~ — replaced by ADR-0014: the provider enters the price on each booking (per resource / per person or a total). |
| FR-PRC-02 | ~~Validity periods (seasonal prices)~~ — removed with the price lists (ADR-0014). |
| FR-PRC-03 | Different prices per agency and per customer: entered per booking by the provider; agencies see a price only after confirmation (ADR-0014). |
| FR-PRC-04 | The booking stores the entered price (price per unit, total, currency). |
| FR-PRC-05 | Price definitions (ADR-0018): providers set a default price per vehicle for an agency on an activity (settings tab "Fiyat Tanım", mobile menu); it fills the price when confirming that agency's request and stays editable there. |

## RPT — Reporting

| ID | Requirement |
|---|---|
| FR-RPT-01 | Operator: bookings, participants, revenue by activity day / month / activity / agency / staff; occupancy by time-slot capacity and by resource pool (S12). |
| FR-RPT-02 | Agency: own bookings and amounts by provider / date / activity / staff (S12). |
| FR-RPT-03 | Admin: organizations, active users, booking volume (admin start page, last 30 days; S12). |
| FR-RPT-04 | CSV export: report table and booking list (Excel-friendly, audited; S12). |

## NTF — Notifications

| ID | Requirement |
|---|---|
| FR-NTF-01 | Emails: invitation, email verification, password reset, booking created/modified/cancelled (to operator and partner). |
| FR-NTF-02 | In-app notification list. [PROPOSED, low priority] |

## ADM — Platform Administration

| ID | Requirement |
|---|---|
| FR-ADM-01 | List organizations and agencies, create them with their first user, suspend/reactivate them, issue set-password links (S4b); list/search users, block/unblock them, sign them out everywhere (S11). |
| FR-ADM-02 | Manage subscription plan and status manually per organization (Q-12). |
| FR-ADM-03 | View audit log: filters by organization, topic, actor type, dates, user; admin page views hidden by default (S11). |
| FR-ADM-04 | Admin access to tenant data is audited and limited to support needs (Q-13): time-limited support access with a reason, read-only, visible to the tenant (ADR-0013, S11). |

## AUD — Audit

| ID | Requirement |
|---|---|
| FR-AUD-01 | Record actor, organization, action, target, timestamp, IP/user-agent, before/after summary for business-critical operations. |
| FR-AUD-02 | Audit records are append-only for application code. |
