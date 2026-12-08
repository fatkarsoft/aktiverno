# ADR-0012: Tenant Kinds (Organization / Agency), Platform-Managed Onboarding, Turkish-Only

## Status
Accepted by the owner (2026-12-08). Supersedes the capability model (`OPERATOR`/`PARTNER`) of ADR-0008 and BR-ROL-02, the
partnership requirement for cross-organization booking, and the multi-language part of TD-012. Implementation: PR 1
(kinds + Turkish-only, this change) and PR 2 (sign-up removal, admin panel).

## Context
After Sprint 4 the owner reviewed the model and corrected it:
- There are two kinds of tenants: **Organizasyon** (service provider: ATV, balloon, boat…) and **Acente** (agency that books
  from providers). "Operator/Partner" capabilities — one tenant being both — are not wanted.
- There is no public "everyone" actor. A company applies through the website (later) or other channels; the **Aktiverno
  platform administration** reviews and creates the account. Self-service sign-up and organization creation must go away.
- Agencies see **all** providers; no partnership approval step. Every agency booking is **approved by the provider**
  (a pending booking already holds capacity).
- All customers are in Turkey: Turkish UI only, time zone `Europe/Istanbul`, currency `TRY`. No per-organization selection.
- One organization per user for now; the model must stay multi-organization capable.
- Later, individual customers may book directly; the model must leave room for that channel.

## Decision
1. `organization_profile.kind`: `PROVIDER` | `AGENCY` (enum `organization_kind`), set at creation and not editable by the tenant.
   `requiredKind(permission)` replaces capabilities: catalogue/resource/schedule/pricing management and `booking:complete`
   require `PROVIDER`; a mismatch is `403 FORBIDDEN` with reason `KIND_REQUIRED`.
2. Partnerships are dropped from the MVP (`partnership:*` permissions removed). Agencies browse every active provider.
3. Agency bookings are always created `PENDING` (capacity held) and confirmed or rejected by the provider. The activity's
   `confirmationMode` is kept for the future direct-customer channel and does not apply to agency bookings.
4. Locale is a constant: `src/shared/locale.ts` (`LOCALE = 'tr'`, `TIME_ZONE = 'Europe/Istanbul'`, `CURRENCY = 'TRY'`).
   The columns `country`, `time_zone`, `default_currency`, `default_locale` are dropped; translatable `{tr, en}` JSON
   columns become plain text (migration keeps the Turkish value, falling back to English). `next-intl` stays as the
   message catalogue (single `tr.json`), so adding a language later is a catalogue change, not a rewrite.
5. Onboarding is platform-managed (PR 2): Better Auth `disableSignUp`, a platform super admin (CLI bootstrap) creates an
   organization or agency and its first user in an `/admin` panel; the first user sets a password from a link (copied
   from the panel now, emailed later). Owners add their own staff the same way. The organization switcher is hidden while
   users have a single membership; memberships stay many-to-many.
6. The future direct-customer channel will be a separate actor (customer account or guest booking), not a third tenant kind.

## Alternatives
- Keep capabilities and hide `PARTNER+OPERATOR`: rejected — the owner wants two clearly separated tenant kinds.
- Keep partnerships for visibility control: rejected for the MVP — agencies must see every provider.
- Keep per-organization locale/time zone with Turkish defaults: rejected (YAGNI); all customers are in Turkey.

## Consequences
+ Simpler permissions, forms and queries; no locale or time-zone branching.
+ Onboarding is controlled by the platform, removing spam sign-ups.
− Expanding abroad later needs the locale columns back (a migration plus UI work).
− Platform administration (super admin, admin panel) moves earlier in the roadmap (PR 2, before Sprint 5).
