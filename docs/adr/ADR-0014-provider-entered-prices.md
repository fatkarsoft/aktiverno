# ADR-0014: Providers Price Each Booking; Agencies Book Without a Price

## Status
Accepted by the owner (2026-12-09). Supersedes the price-list parts of SPR-005-T003, BR-PRC-03/05, BR-BKG-13 and the
"one price list for all agencies" decision of Q-04 (2026-12-08).

## Context
Activity providers give different prices to individual customers and to agencies, and different prices from one
agency to the next. ATV-style activities are priced per vehicle, while the booking still needs to record how many
people come. A shared price list that agencies could see did not match how the business works.

## Decision
1. **No price lists.** The `activity_price` table, the price API (`/activities/{id}/prices`) and the "Fiyatlar" editor are
   removed. Prices already recorded on bookings stay.
2. **The provider enters the price on each booking**: a price per resource (bookings by resource count, e.g. per ATV)
   or per person (`unitPriceMinor`), or a total (`totalMinor`). Without a total, total = unit price × resources
   (or × people). A typed total wins: it is stored without a price per unit, so later count changes never recompute
   it. Stored on the booking (`unit_price_minor`, `total_minor`); lines and change requests carry no prices.
3. **Own bookings** (provider staff) require a price at creation (422 `PRICE_REQUIRED`).
4. **Agency requests carry no price.** Agencies send none (schema), quotes and the provider catalogue show none.
   `total_minor` is null while the request is pending. **Confirming requires a price** (422 `PRICE_REQUIRED`);
   from then on the agency sees the price (detail, list, reports, emails). A pending request cannot be priced early
   (409 `PRICE_ON_CONFIRM`).
5. **Changes**: when the count changes, a price per resource / per person follows the new count; a typed total stays.
   A new price sent with new counts is multiplied by the new counts.
   Approving an agency's change request takes a new price, or applies the price per unit to the new count; a booking
   priced by total needs a new price (422 `PRICE_REQUIRED`).
6. **People and resources**: bookings by resource count require the number of people (`participants`, 422
   `PARTICIPANTS_REQUIRED`); there is no rule between the two (owner decision 2026-12-09).
7. Agency requests always wait for the provider (they did already; `confirmationMode` stays unused).

## Consequences
- Revenue reports count only priced bookings; pending agency requests carry no revenue (they did not before either).
- The `pricing:manage` permission is unused for now; agency-specific saved prices could reuse it later.
- Migration `20261209170000_provider_pricing` drops `activity_price`, `booking.list_total_minor`,
  `booking_line.unit_price_minor` and `booking_change.list_total_minor`, makes `booking.total_minor` nullable, adds
  `booking.unit_price_minor`, clears the list price of pending agency requests and strips the unit price from the
  lines of open change requests.
