# Architecture Decision Records

Format: `ADR-NNNN-short-title.md` with sections Status, Context, Decision, Alternatives, Consequences.
Statuses: `Proposed` → `Accepted` | `Rejected`; an accepted ADR is changed only by a new ADR that marks it `Superseded by ADR-XXXX`.
Never edit the decision of an accepted ADR silently.

| ADR | Title | Status |
|---|---|---|
| [0001](ADR-0001-modular-monolith-nextjs.md) | Single Next.js modular monolith | Proposed |
| [0002](ADR-0002-module-boundaries.md) | Module boundaries; reservations as one consistency boundary | Proposed |
| [0003](ADR-0003-shared-database-row-tenancy.md) | Shared database with row-level tenancy | Proposed |
| [0004](ADR-0004-overbooking-prevention.md) | Overbooking prevention with pool row locks | Proposed |
| [0005](ADR-0005-transactional-outbox.md) | Transactional outbox for integration events | Proposed |
| [0006](ADR-0006-background-worker.md) | Background worker without a queue broker in MVP | Proposed |
| [0007](ADR-0007-docker-compose-vps.md) | Docker Compose on a single Linux VPS | Proposed |
| [0008](ADR-0008-better-auth-organizations.md) | Better Auth organization plugin + code-defined permissions | Proposed (spike validated) |
| [0009](ADR-0009-git-branching.md) | Git branching: main + short-lived branches | Proposed |
| [0010](ADR-0010-realtime-pubb.md) | Realtime notifications with Pubb | Proposed |
| [0011](ADR-0011-booking-modes.md) | Booking modes (sessions, rentals) and booking unit | Superseded by 0015 |
| [0012](ADR-0012-tenant-kinds-platform-onboarding.md) | Tenant kinds (Organization/Agency), platform-managed onboarding, Turkish-only | Accepted |
| [0013](ADR-0013-support-access.md) | Support access (no impersonation) and account blocking | Accepted |
| [0014](ADR-0014-provider-entered-prices.md) | Providers price each booking; agencies book without a price | Accepted |
| [0015](ADR-0015-one-activity-model-booking-numbers.md) | One activity model (resources × fixed duration) and plain booking numbers | Accepted |
| [0016](ADR-0016-retire-session-model.md) | Retire the session / per-person model from code, API and schema | Accepted |
| [0017](ADR-0017-mobile-app-react-native.md) | Mobile app with React Native, Expo and HeroUI Native (design follows the web) | Accepted |
| [0018](ADR-0018-agency-price-definitions.md) | Price definitions per agency and activity (suggested on confirmation); ATV riders per vehicle | Accepted |
