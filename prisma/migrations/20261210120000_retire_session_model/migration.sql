-- ADR-0016: retire the session / per-person model. Activities are booked by resource count for a fixed duration at the
-- day's start times (ADR-0015); sessions, schedules, participant categories, booking lines and requirement modes go.

-- The pool each activity sells: copied from its (single, PER_UNIT) requirement before that table is dropped.
-- CreateTable
CREATE TABLE "activity_pool" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "pool_id" UUID NOT NULL,

    CONSTRAINT "activity_pool_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "activity_pool_activity_id_key" ON "activity_pool"("activity_id");

-- CreateIndex
CREATE INDEX "activity_pool_organization_id_idx" ON "activity_pool"("organization_id");

-- CreateIndex
CREATE INDEX "activity_pool_pool_id_idx" ON "activity_pool"("pool_id");

-- AddForeignKey
ALTER TABLE "activity_pool" ADD CONSTRAINT "activity_pool_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "resource_pool"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "activity_pool" ("id", "organization_id", "activity_id", "pool_id")
SELECT DISTINCT ON ("activity_id") "id", "organization_id", "activity_id", "pool_id"
FROM "activity_resource_requirement"
ORDER BY "activity_id", CASE "mode" WHEN 'PER_UNIT' THEN 0 ELSE 1 END, "id";

-- Duration and opening hours become required (ADR-0015 already filled them; defaults for safety).
UPDATE "activity" SET "duration_minutes" = 60 WHERE "duration_minutes" IS NULL;
UPDATE "activity" SET "opening_hours" = '[]' WHERE "opening_hours" IS NULL;

-- DropForeignKey
ALTER TABLE "activity_resource_requirement" DROP CONSTRAINT "activity_resource_requirement_pool_id_fkey";

-- DropForeignKey
ALTER TABLE "activity_session" DROP CONSTRAINT "activity_session_schedule_id_fkey";

-- DropForeignKey
ALTER TABLE "booking" DROP CONSTRAINT "booking_session_id_fkey";

-- DropForeignKey
ALTER TABLE "booking_change" DROP CONSTRAINT "booking_change_session_id_fkey";

-- DropForeignKey
ALTER TABLE "booking_line" DROP CONSTRAINT "booking_line_booking_id_fkey";

-- DropForeignKey
ALTER TABLE "participant_category" DROP CONSTRAINT "participant_category_activity_id_fkey";

-- DropIndex
DROP INDEX "booking_session_id_idx";

-- DropIndex
DROP INDEX "booking_change_session_id_idx";

-- AlterTable
ALTER TABLE "activity" DROP COLUMN "booking_cutoff_minutes",
DROP COLUMN "booking_mode",
DROP COLUMN "booking_unit",
DROP COLUMN "buffer_minutes",
DROP COLUMN "cancellation_cutoff_minutes",
DROP COLUMN "cancellation_fee_percent",
DROP COLUMN "cancellation_policy",
DROP COLUMN "confirmation_mode",
DROP COLUMN "max_participants_per_booking",
DROP COLUMN "max_participants_per_resource",
DROP COLUMN "meeting_point",
DROP COLUMN "min_participants",
DROP COLUMN "preparation_minutes",
DROP COLUMN "rental_max_minutes",
DROP COLUMN "rental_min_minutes",
DROP COLUMN "rental_step_minutes",
DROP COLUMN "requirements",
DROP COLUMN "session_capacity",
ALTER COLUMN "duration_minutes" SET NOT NULL,
ALTER COLUMN "duration_minutes" SET DEFAULT 60,
ALTER COLUMN "opening_hours" SET NOT NULL,
ALTER COLUMN "opening_hours" SET DEFAULT '[]';

-- AlterTable
ALTER TABLE "booking" DROP COLUMN "seats",
DROP COLUMN "session_id";

-- AlterTable
ALTER TABLE "booking_change" DROP COLUMN "held_seats",
DROP COLUMN "lines",
DROP COLUMN "seats",
DROP COLUMN "session_id";

-- DropTable
DROP TABLE "activity_resource_requirement";

-- DropTable
DROP TABLE "activity_session";

-- DropTable
DROP TABLE "booking_line";

-- DropTable
DROP TABLE "participant_category";

-- DropTable
DROP TABLE "schedule";

-- DropEnum
DROP TYPE "booking_mode";

-- DropEnum
DROP TYPE "booking_unit";

-- DropEnum
DROP TYPE "confirmation_mode";

-- DropEnum
DROP TYPE "requirement_mode";

-- DropEnum
DROP TYPE "session_status";

