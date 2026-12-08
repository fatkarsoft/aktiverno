-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('OPEN', 'CLOSED', 'CANCELLED');

-- CreateTable
CREATE TABLE "schedule" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "name" TEXT,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "weekdays" SMALLINT[] NOT NULL,
    "start_times" TEXT[] NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_session" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "schedule_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "capacity_cap" INTEGER,
    "booked_seats" INTEGER NOT NULL DEFAULT 0,
    "status" "session_status" NOT NULL DEFAULT 'OPEN',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "activity_session_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "schedule_organization_id_activity_id_idx" ON "schedule"("organization_id", "activity_id");

-- CreateIndex
CREATE INDEX "activity_session_organization_id_starts_at_idx" ON "activity_session"("organization_id", "starts_at");

-- CreateIndex
CREATE INDEX "activity_session_schedule_id_idx" ON "activity_session"("schedule_id");

-- CreateIndex
CREATE UNIQUE INDEX "activity_session_activity_id_starts_at_key" ON "activity_session"("activity_id", "starts_at");

-- AddForeignKey
ALTER TABLE "activity_session" ADD CONSTRAINT "activity_session_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "schedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Integrity (SPR-005-T001)
ALTER TABLE "schedule"
  ADD CONSTRAINT "schedule_validity_check" CHECK ("valid_to" IS NULL OR "valid_to" >= "valid_from"),
  ADD CONSTRAINT "schedule_weekdays_check" CHECK (cardinality("weekdays") > 0 AND "weekdays" <@ ARRAY[1,2,3,4,5,6,7]::smallint[]),
  ADD CONSTRAINT "schedule_start_times_check" CHECK (cardinality("start_times") > 0);
ALTER TABLE "activity_session"
  ADD CONSTRAINT "activity_session_range_check" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "activity_session_capacity_cap_check" CHECK ("capacity_cap" IS NULL OR "capacity_cap" > 0),
  ADD CONSTRAINT "activity_session_booked_seats_check" CHECK ("booked_seats" >= 0);
