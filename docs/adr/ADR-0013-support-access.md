# ADR-0013: Support Access and Account Blocking by the Platform Administration

## Status
Proposed (2026-12-09, SPR-011). Implements the recommended answer to Q-13 and the open security question on impersonation
(SECURITY.md §8); waiting for the owner's confirmation.

## Context
Platform admins (ADR-0012) create and suspend tenants but are not members of them. Support cases need someone at Aktiverno to
see what a customer sees (a booking that "disappeared", a wrong price), and the platform must be able to stop a single
person (a former employee, a compromised account) without suspending the whole organization. Booking and guest data are
personal data (KVKK); every access must be justified and traceable (FR-ADM-04).

## Decision
1. **No impersonation.** Admins never act as a user and never write tenant data through support.
2. **Support access** (`support_access` table): an admin opens a time-limited (30, 60 or 120 minutes) access to one
   organization with a written reason (≥ 10 characters). One open access per admin and organization; it can be ended early
   and lapses on its own.
3. Under an open access the admin reads the organization's bookings and one booking with its history, through dedicated
   endpoints (`/api/v1/admin/organizations/{id}/support/…`) that build a read-only organization context (`booking:read`
   only) and reuse the tenant's own scoping (`listBookingsIn`, `readOne`, `bookingHistoryIn`).
4. Starting, ending and **every read** are audited on the organization (`support.access_started`, `support.access_ended`,
   `support.bookings_viewed`, `support.booking_viewed`, with `supportAccessId`).
5. The organization's owners and managers (`audit:read`) see every access — who, when, how long, why — in
   Ayarlar → Organizasyon (`GET /api/v1/organization/support-accesses`).
6. **Account blocking**: `user.disabled_at`. Blocking deletes the user's sessions in the same transaction; a Better Auth
   `session.create` database hook refuses new sessions (`ACCOUNT_DISABLED`, raised only after the password was verified, so
   it reveals nothing to a guesser); `getCurrentSession` also treats a blocked user as signed out. Platform admin accounts
   are not blocked or managed here (CLI only).

## Consequences
- Admins see tenant booking data only with a reason, for a limited time, and visibly to the tenant.
- Extending support access to other areas (activities, resources) means adding read-only `support*` use cases the same way.
- The audit log grows with admin page views; the audit viewer hides admin page views by default (they stay recorded).
