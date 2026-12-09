-- ADR-0014 (owner decision 2026-12-09): providers price every booking themselves; price lists are removed.
-- Agencies book without a price; the provider enters it when confirming.

-- Price lists are dropped (owner: "Tamamen kaldırılsın"); prices already on bookings are kept.
DROP TABLE "activity_price";

-- Booking: the entered price (per resource / per person) and a total that is empty only on pending agency requests.
ALTER TABLE "booking" ADD COLUMN "unit_price_minor" INTEGER;
ALTER TABLE "booking" ALTER COLUMN "total_minor" DROP NOT NULL;
ALTER TABLE "booking" DROP COLUMN "list_total_minor";

-- Agency requests still waiting for the provider lose their list price: the provider prices them on confirmation.
UPDATE "booking" SET "total_minor" = NULL WHERE "status" = 'PENDING' AND "agency_organization_id" IS NOT NULL;

-- Lines and change requests carry no prices any more.
ALTER TABLE "booking_line" DROP COLUMN "unit_price_minor";
ALTER TABLE "booking_change" DROP COLUMN "list_total_minor";

-- Open change requests filed before this change carry a unit price inside their lines: drop it.
UPDATE "booking_change"
SET "lines" = (SELECT coalesce(jsonb_agg(elem - 'unitPriceMinor'), '[]'::jsonb) FROM jsonb_array_elements("lines") AS elem)
WHERE jsonb_typeof("lines") = 'array';
