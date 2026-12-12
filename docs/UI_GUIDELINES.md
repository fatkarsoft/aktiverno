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

## 5. Mobile app design (ADR-0017)

The mobile app (React Native, Expo, HeroUI Native + Uniwind) must look like the web app. HeroUI Native's theme
variables (`mobile/global.css`, `@layer theme` → `@variant light` / `@variant dark`) take the values of the web's
Untitled UI tokens below; the web theme (`src/ui/styles/theme.css`) is the source, and a unit test checks that every row
resolves to the same color in both. Screens use HeroUI's semantic classes (`bg-accent`, `text-muted`, …), never raw
colors. Secondary buttons use HeroUI's `outline` variant (white with the field border, like Untitled UI's secondary). Palette names (`neutral`, `red`, `yellow`, `green`) are Tailwind v4's defaults on both sides; `brand` is the
Untitled UI purple from `theme.css`.

| HeroUI Native variable | Web token | Light | Dark |
|---|---|---|---|
| `--background` | `bg-primary` | white | neutral-950 |
| `--foreground` | `text-primary` | neutral-900 | neutral-50 |
| `--surface` (cards, lists) | `bg-primary_alt` | white | neutral-900 (`bg-secondary`) |
| `--surface-secondary` | `bg-secondary` | neutral-50 | neutral-900 |
| `--surface-tertiary` | `bg-tertiary` | neutral-100 | neutral-800 |
| `--overlay` (sheets, dialogs) | `bg-primary_alt` | white | neutral-900 |
| `--muted` (secondary text) | `text-tertiary` | neutral-600 | neutral-400 |
| `--default` (chips, secondary fills) | `bg-tertiary` | neutral-100 | neutral-800 |
| `--accent` (primary button) | `bg-brand-solid` | brand-600 `#7F56D9` | brand-600 |
| `--accent-foreground` | `text-white` | white | white |
| `--focus` | `focus-ring` | brand-500 | brand-500 |
| `--link` | `text-brand-secondary` | brand-700 | neutral-300 |
| `--border`, `--separator` | `border-secondary` | neutral-200 | neutral-800 |
| `--field-background` | `bg-primary` | white | neutral-950 |
| `--field-foreground` | `text-primary` | neutral-900 | neutral-50 |
| `--field-placeholder` | `text-placeholder` | neutral-500 | neutral-500 |
| `--field-border` | `border-primary` | neutral-300 | neutral-700 |
| `--danger` | `bg-error-solid` | red-600 | red-600 |
| `--warning` | `fg-warning-primary` | yellow-600 | yellow-500 |
| `--success` | `fg-success-primary` | green-600 | green-500 |

Other tokens:

- **Font**: Inter, as on the web. The four HeroUI font variables (`--font-normal`, `--font-medium`, `--font-semibold`,
  `--font-bold`) are all set to the bundled Inter faces (400/500/600/700; SIL OFL), loaded before the provider; no
  system-font fallback for single weights.
- **Type scale**: the web's `text-xs` 12/18, `text-sm` 14/20, `text-md` 16/24, `text-lg` 18/28, `text-xl` 20/30,
  `display-xs` 24/32 (px size / line height). Body text 14 or 16; screen titles `display-xs`.
- **Radius**: buttons and fields 8 px (`rounded-lg`), cards and sheets 12 px (`rounded-xl`), badges and avatars full.
- **Shadows**: fields and buttons `shadow-xs` (0 1px 2px rgb(0 0 0 / 5%)), cards `shadow-sm`; HeroUI's
  `--field-shadow` and `--surface-shadow` take these values.
- **Icons**: the same Untitled UI icons as the web if their licence allows use in the app (M0 check), otherwise the
  closest MIT set; 20 px in lists and buttons, stroke as on the web.
- **Status badges**: the same colors and Turkish labels as the web's booking status badges.
- **Theme**: light only (owner decision 2026-12-13, SPR-015-T009): `userInterfaceStyle: light` and `Uniwind.setTheme('light')`.
  The dark variables stay in `global.css` (checked against the web) in case the owner wants dark mode back.
- **Screen kit** (`mobile/src/components/ui.tsx`, `booking-card.tsx`, `date-strip.tsx`, `icon.tsx`): page header,
  titled sections on 16 px cards, stat tiles, filter chips, key/value rows with icons, empty states; booking cards carry
  the status as a left color bar and the web's badge. New bookings sit behind a raised centre "+" tab.
- **Touch targets**: at least 44 × 44 px; primary actions at the bottom of the screen within thumb reach.

Note (2026-12-10): §2 lists `#6941C6` (brand-700) as the primary color, while the web's solid buttons use
`bg-brand-solid` = brand-600 `#7F56D9`. The mobile app follows what the web shows (brand-600) until the owner
approves the brand colors.
