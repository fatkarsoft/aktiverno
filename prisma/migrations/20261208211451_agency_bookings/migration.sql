-- CreateEnum
CREATE TYPE "booking_cancel_source" AS ENUM ('PROVIDER_CANCELLED', 'PROVIDER_REJECTED', 'AGENCY_CANCELLED', 'HOLD_EXPIRED');

-- AlterTable
ALTER TABLE "booking" ADD COLUMN     "cancel_source" "booking_cancel_source";

-- CreateIndex
CREATE INDEX "booking_agency_organization_id_starts_at_idx" ON "booking"("agency_organization_id", "starts_at");

-- Agency bookings (S7): a pending booking always belongs to an agency and has a hold deadline (BR-BKG-02/03).
ALTER TABLE "booking" ADD CONSTRAINT "booking_pending_hold_check"
  CHECK ("status" <> 'PENDING' OR ("hold_expires_at" IS NOT NULL AND "agency_organization_id" IS NOT NULL));
-- A cancelled booking records where the cancellation came from (existing rows: provider cancellations).
UPDATE "booking" SET "cancel_source" = 'PROVIDER_CANCELLED' WHERE "status" = 'CANCELLED' AND "cancel_source" IS NULL;
ALTER TABLE "booking" ADD CONSTRAINT "booking_cancel_source_check"
  CHECK (("status" = 'CANCELLED') = ("cancel_source" IS NOT NULL));
-- Hold expiry job: pending bookings by deadline.
CREATE INDEX "booking_pending_hold_idx" ON "booking"("hold_expires_at") WHERE "status" = 'PENDING';
