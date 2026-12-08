-- CreateEnum
CREATE TYPE "booking_change_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "resource_allocation" ADD COLUMN     "change_id" UUID;

-- CreateTable
CREATE TABLE "booking_change" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "agency_organization_id" TEXT NOT NULL,
    "status" "booking_change_status" NOT NULL,
    "session_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 0,
    "units" INTEGER NOT NULL DEFAULT 0,
    "participants" INTEGER NOT NULL DEFAULT 0,
    "held_seats" INTEGER NOT NULL DEFAULT 0,
    "lines" JSONB NOT NULL,
    "list_total_minor" INTEGER NOT NULL,
    "hold_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decision_reason" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "created_by_user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "booking_change_booking_id_idx" ON "booking_change"("booking_id");

-- CreateIndex
CREATE INDEX "booking_change_organization_id_status_idx" ON "booking_change"("organization_id", "status");

-- AddForeignKey
ALTER TABLE "resource_allocation" ADD CONSTRAINT "resource_allocation_change_id_fkey" FOREIGN KEY ("change_id") REFERENCES "booking_change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_change" ADD CONSTRAINT "booking_change_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_change" ADD CONSTRAINT "booking_change_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "activity_session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity (S8)
ALTER TABLE "booking_change"
  ADD CONSTRAINT "booking_change_range_check" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "booking_change_counts_check"
    CHECK ("seats" >= 0 AND "units" >= 0 AND "participants" >= 0 AND "held_seats" >= 0 AND "list_total_minor" >= 0),
  ADD CONSTRAINT "booking_change_decision_check" CHECK (("status" = 'PENDING') = ("decided_at" IS NULL));
-- At most one open change request per booking.
CREATE UNIQUE INDEX "booking_change_one_pending_idx" ON "booking_change"("booking_id") WHERE "status" = 'PENDING';
-- Hold expiry job: pending change requests by deadline.
CREATE INDEX "booking_change_pending_hold_idx" ON "booking_change"("hold_expires_at") WHERE "status" = 'PENDING';
-- Sessions referenced by change requests are never deleted (plan sync looks them up).
CREATE INDEX "booking_change_session_id_idx" ON "booking_change"("session_id");
