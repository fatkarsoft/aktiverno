# ADR-0018: Price Definitions per Agency and Activity; ATV Riders per Vehicle

## Status
Accepted by the owner (2026-12-20). Amends ADR-0014 decisions 1 ("no price lists") and 6 ("no rule between people and
resources"); the rest of ADR-0014 stands.

## Context
Providers confirm many agency requests at the same agreed price per vehicle, typing it each time. They asked for a list
where they can keep a default price for each agency ("Fiyat Tanım") that fills the price when confirming, while the
price stays editable per booking. They also asked that ATV bookings carry two riders per vehicle at most and may leave
one seat empty.

## Decision
1. **Price definitions** (`agency_price`, catalog module): a provider keeps at most one price per resource for each
   agency × activity pair (integer kuruş, `TRY`). Owners and managers edit them (`pricing:manage`, the permission
   ADR-0014 kept for this); staff who confirm requests can read them (`activity:read`). Web: settings tab "Fiyat Tanım"
   (`/settings/prices`); mobile: Menu → Fiyat Tanım. API: `GET /agencies`, `GET/PUT /agency-prices`,
   `DELETE /agency-prices/{id}`.
2. **A suggestion only.** The definition is offered as the price per resource when the provider confirms a pending
   request of that agency (`suggestedUnitPriceMinor` on the provider's booking views; null for agencies, own bookings,
   and bookings priced per person). The provider may change or clear it; the booking stores what was confirmed
   (ADR-0014 decision 2). Changing or removing a definition never changes a booking, and agencies never see definitions.
3. **ATV riders** (BR-BKG-15): on activities whose type is "ATV", N vehicles carry 2N or 2N − 1 people (422
   `PARTICIPANTS_PER_VEHICLE`). Other activity types keep a free people count. On an agency's change request the people
   count waits with the vehicle count and applies on approval.

## Consequences
- One extra query per booking list page or detail for providers (pending agency requests only).
- Archiving an activity keeps its definitions; deleting it removes them (cascade).
- Seasonal or per-customer price lists remain out of scope.
