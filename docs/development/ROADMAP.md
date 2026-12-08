# Roadmap

Status: **[PROPOSED]** — refined from the initial 18-sprint list into testable vertical slices. Sprint length assumed 1–2 weeks of agent-assisted work [ASSUMPTION].
Testing, security and tenant isolation are part of every sprint, not only S13.

| Sprint | Goal (vertical slice) | Key outputs | Depends on |
|---|---|---|---|
| S0 | Product analysis, architecture, agent infrastructure | Docs, ADRs, tasks (this phase) | – |
| S1 | Engineering foundation | Next.js 16 + TS strict scaffold, lint/format, Vitest, Docker Compose (PostgreSQL, Redis, Mailpit), Prisma 7 setup, health endpoints, shared kernel (problem details, RequestContext, logger), dependency-cruiser, Dockerfile, CI, `.env.example` | S0 approval |
| S2 | Identity | Better Auth email/password, verification, reset, sessions, i18n shell, app shell with Untitled UI, sign-in/up screens; org-plugin spike (ADR-0008) | S1 |
| S3 | Organizations, membership, permissions, tenancy | Create org + profile + capabilities, active org switch, invitations, roles→permissions, `authorize()`, tenant-isolation test harness, audit log, outbox table + worker skeleton | S2 |
| S4 | Operator setup: catalog + resources | Activity types, activities, participant categories, policies; resource pools, units, unavailability; activity resource requirements; screens | S3 |
| S5 | Scheduling, availability, base pricing | Schedules + exceptions, session materialization job, manual sessions, close/cancel session (no bookings yet), availability query; base price lists | S4 |
| S6 | **Booking engine core** | Direct (operator) booking create with pool locking, idempotency, price snapshot, history, outbox events; **concurrency test suite**; booking list/detail | S5 |
| S7 | Partnerships + partner booking | Partnership lifecycle, allowed activities, partner price lists, partner availability and booking, partner workspace | S6 |
| S8 | Booking lifecycle | Modify, cancel, pending/confirm + hold expiry job, complete/no-show, unit assignment (exclusion constraint), capacity-reduction conflicts; extended concurrency tests | S7 |
| S9 | Notifications & realtime refresh | Email provider adapter + templates (tr/en), outbox consumers, Pubb realtime adapter + `/api/realtime/auth` + client refetch (ADR-0010), polling fallback | S8 |
| S10 | Dashboards & calendar | Operator dashboard, partner dashboard, booking calendar (TD-015), filters | S8 |
| S11 | Platform administration | Admin org/user management, manual subscriptions/plans, audit viewer, support access | S3 (can run parallel after S8) |
| S12 | Reporting | Bookings, occupancy, partner sales reports, CSV export | S8 |
| S13 | Hardening | Security review (ASVS checklist), rate-limit tuning, performance tests, E2E Playwright suite, backup/restore drill, KVKK items | S9–S12 |
| S14 | Staging & production launch | VPS provisioning, proxy/TLS, CD pipeline, monitoring, pilot customer onboarding | S13 + owner approval |

Changes vs. initial roadmap: S3+S4 merged (org + permissions are one slice); catalog and resources combined (operator setup slice);
booking engine built before partnerships so the hardest invariant is proven early with direct bookings; concurrency tests start in S6 instead of a dedicated S11;
realtime via Pubb (S9); Inkspect AI PR review set up in S1; reporting and admin can run in parallel after S8.

## Milestones

- **M1 (end S3)**: users, organizations, permissions, tenant isolation verified.
- **M2 (end S6)**: operator can configure and book; overbooking-proof under concurrency (tests green).
- **M3 (end S8)**: full partner booking lifecycle — functional MVP core.
- **M4 (end S14)**: production pilot.
