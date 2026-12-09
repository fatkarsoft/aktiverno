# UI Guidelines

Status: **[PROPOSED]**. Visual identity (colors, logo, typography) is a proposal until the owner approves it.

## 1. Design System

- **Untitled UI React — open-source (free) components only**, MIT-licensed. Components are copied into the repo (`src/ui/components/`) from the
  Untitled UI repository (pinned commit in TECHNOLOGY_DECISIONS.md), not installed as a package; add more the same way (or via the CLI). Untitled UI PRO is not used or required.
- Built on React Aria (accessibility) and Tailwind CSS v4 (semantic tokens such as `text-primary`, `bg-secondary`).
- Do not mix other primary design systems (no MUI, shadcn, Chakra, Ant). Additional free libraries only when Untitled UI free cannot
  cover a need (e.g. calendar/scheduler view — TD-015), recorded in TECHNOLOGY_DECISIONS.md.
- The MIT license of the copied version is kept in `src/ui/LICENSE-untitledui.txt`.

## 2. Brand (proposal)

| Item | Proposal | Status |
|---|---|---|
| Name / slogan | Aktiverno — "Powering every experience." | APPROVED |
| Primary color | `#6941C6` (Untitled UI brand-600 purple) | PROPOSED |
| Font | Inter (Untitled UI default), self-hosted via `@fontsource-variable/inter` (no request to Google Fonts) | ADOPTED |
| Logo | Not available | PENDING |

Tokens are centralized in the Tailwind theme (`src/ui/styles/theme.css`); components never use raw hex values.

## 3. Principles

- Mobile-first, responsive (operations staff use phones in the field; partners use desktop).
- Role- and kind-aware navigation: menu items appear according to the active organization's kind (provider/agency) and the user's permissions.
- Layout (owner request 2026-12-09): Untitled UI **sidebar navigation** — fixed left sidebar on `lg` and up (logo, organization,
  pages; settings, account with theme toggle and sign-out at the bottom); below `lg` a top bar whose menu button opens the same
  sidebar as a modal drawer (React Aria `ModalOverlay`/`Dialog`, closes on navigation). Implemented in `src/features/shell/app-shell.tsx`.
- Top bar (owner request 2026-12-09), sticky above the content: page path (breadcrumbs, `lg`+), quick booking search
  (`md`+), notification bell with the number of requests waiting, "Yeni randevu" (providers → new booking, agencies → provider
  directory); on small screens logo, bell and menu button. Pages no longer repeat the new-booking action in their header.
  `src/features/shell/topbar.tsx`.
- Organization switcher always visible in the app shell.
- Every data view has **loading** (skeleton), **empty** (explanation + primary action) and **error** (message + retry) states.
- Forms: inline validation, server errors mapped to fields via problem `errors[].pointer`, disabled submit while pending, idempotent submission.
- Light and dark mode (system default, user override).
- Turkish only (ADR-0012); never hardcode user-facing strings; format dates/times in `Europe/Istanbul` with Turkish formatting.
- Accessibility: WCAG 2.1 AA, keyboard navigation, focus states, sufficient contrast in both themes.
- Show capacity as numbers and color + text (not color alone).

## 4. Screen Inventory (MVP)

| Screen | Audience | Notes |
|---|---|---|
| Sign in / sign up / verify email / reset password | All | |
| Organization selection / create organization | All | after login if >1 membership |
| Operator dashboard | Operator | today's sessions, occupancy, pending bookings, alerts |
| Partner dashboard | Partner | upcoming bookings, quick booking |
| Availability & booking creation | Operator, Partner | date picker → sessions with remaining seats → participants → guest → confirm |
| Booking calendar | Operator, Partner | day/week view by activity; library TD-015 |
| Booking list + detail + modify + cancel | Operator, Partner | filters: date, status, activity, partner |
| Activities (list, editor incl. participant categories, requirements, policies) | Operator | |
| Resources (pools, units, unavailability) | Operator | |
| Schedules & sessions | Operator | recurring rules, exceptions, close/cancel sessions |
| Pricing (price lists) | Operator | |
| Partners / Operators (partnerships) | Both | invite, accept, allowed activities, price list |
| Team (members, invitations, roles) | Both | |
| Reports | Both | tables + simple charts, CSV export |
| Settings (organization profile, locale, time zone, currency) | Both | |
| Admin: organizations, users, subscriptions, audit log | Platform admin | |

## Implementation notes (Sprint 2)

- Language: Turkish only; all UI text comes from `src/i18n/messages/tr.json` (type-checked keys).
- Terminology (owner decision 2026-12-08): a bookable time slot (code: session) is **randevu saati**; what an agency books
  (code: booking) is **randevu**. "Seans" and "rezervasyon" are not used in the UI. Organization = **Organizasyon**
  (provider), agency = **Acente**.
- Theme: light/dark via next-themes on the `<html>` class (`light-mode` / `dark-mode`, Untitled UI's dark variant); default = system.
- Links and menus use React Aria components; `src/ui/providers.tsx` wires React Aria navigation to the Next.js router.
- Screen code lives in `src/features/<area>/`; `src/app/**/page.tsx` stays thin.


## Layout on wide screens (2026-12-09)

- The content area is up to 1920 px wide (`AppShell` main: `max-w-[1920px]`), padded `px-4` / `md:px-8` / `2xl:px-10`.
- Lists and card grids use the full width; card grids add columns at `xl`/`2xl`.
- Detail and form pages use two columns from `xl` (1280 px): main content left, a sticky side column right (booking detail:
  change requests + history; new/edit booking: summary + actions; activity editor: status, resources, requirements).
  Below `xl` the side column stacks under (or, for the activity editor, above) the main column.
- Short settings forms use `SideLayout` + `InfoPanel` (`src/features/shared/side-layout.tsx`): form capped at 48rem, an
  explanatory panel beside it from `xl`.
- The start page uses larger KPI cards with icons and a 3:2 panel grid; the calendar shows 7 columns from `xl`
  (2 on `sm`, 4 on `lg`) and stretches the day columns to the viewport height.
- Check every layout change at 390, 820, 1366 and 1920 px: no horizontal overflow.
