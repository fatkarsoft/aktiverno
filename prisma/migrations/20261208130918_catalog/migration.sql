-- CreateEnum
CREATE TYPE "booking_mode" AS ENUM ('SESSION', 'RENTAL');

-- CreateEnum
CREATE TYPE "booking_unit" AS ENUM ('PARTICIPANT', 'RESOURCE');

-- CreateEnum
CREATE TYPE "activity_status" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "confirmation_mode" AS ENUM ('AUTO', 'MANUAL');

-- CreateEnum
CREATE TYPE "requirement_mode" AS ENUM ('PER_PARTICIPANT', 'PER_BOOKING', 'PER_GROUP', 'PER_UNIT');

-- CreateTable
CREATE TABLE "activity" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "description" JSONB,
    "booking_mode" "booking_mode" NOT NULL,
    "booking_unit" "booking_unit" NOT NULL,
    "duration_minutes" INTEGER,
    "preparation_minutes" INTEGER NOT NULL DEFAULT 0,
    "buffer_minutes" INTEGER NOT NULL DEFAULT 0,
    "rental_min_minutes" INTEGER,
    "rental_max_minutes" INTEGER,
    "rental_step_minutes" INTEGER,
    "opening_hours" JSONB,
    "min_participants" INTEGER,
    "max_participants_per_booking" INTEGER,
    "session_capacity" INTEGER,
    "max_participants_per_resource" INTEGER,
    "meeting_point" TEXT,
    "requirements" JSONB,
    "confirmation_mode" "confirmation_mode" NOT NULL DEFAULT 'AUTO',
    "booking_cutoff_minutes" INTEGER,
    "cancellation_cutoff_minutes" INTEGER,
    "cancellation_policy" JSONB,
    "cancellation_fee_percent" INTEGER,
    "status" "activity_status" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "participant_category" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" JSONB NOT NULL,
    "capacity_weight" INTEGER NOT NULL,
    "min_age" INTEGER,
    "max_age" INTEGER,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "participant_category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_settings" (
    "organization_id" TEXT NOT NULL,
    "booking_cutoff_minutes" INTEGER NOT NULL DEFAULT 60,
    "cancellation_cutoff_minutes" INTEGER NOT NULL DEFAULT 1440,
    "cancellation_policy" JSONB,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "catalog_settings_pkey" PRIMARY KEY ("organization_id")
);

-- CreateTable
CREATE TABLE "activity_resource_requirement" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "pool_id" UUID NOT NULL,
    "mode" "requirement_mode" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "group_size" INTEGER,

    CONSTRAINT "activity_resource_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_organization_id_status_idx" ON "activity"("organization_id", "status");

-- CreateIndex
CREATE INDEX "participant_category_organization_id_idx" ON "participant_category"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "participant_category_activity_id_code_key" ON "participant_category"("activity_id", "code");

-- CreateIndex
CREATE INDEX "activity_resource_requirement_organization_id_idx" ON "activity_resource_requirement"("organization_id");

-- CreateIndex
CREATE INDEX "activity_resource_requirement_pool_id_idx" ON "activity_resource_requirement"("pool_id");

-- CreateIndex
CREATE UNIQUE INDEX "activity_resource_requirement_activity_id_pool_id_key" ON "activity_resource_requirement"("activity_id", "pool_id");

-- AddForeignKey
ALTER TABLE "participant_category" ADD CONSTRAINT "participant_category_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activity_resource_requirement" ADD CONSTRAINT "activity_resource_requirement_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "resource_pool"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Activity invariants (FR-CAT-02, ADR-0011). Minutes are bounded to one week; completeness for ACTIVE is checked in the app.
ALTER TABLE "activity" ADD CONSTRAINT "activity_minutes_check" CHECK (
  ("duration_minutes" IS NULL OR "duration_minutes" BETWEEN 1 AND 10080)
  AND "preparation_minutes" BETWEEN 0 AND 1440 AND "buffer_minutes" BETWEEN 0 AND 1440
  AND ("rental_min_minutes" IS NULL OR "rental_min_minutes" BETWEEN 1 AND 10080)
  AND ("rental_max_minutes" IS NULL OR "rental_max_minutes" BETWEEN 1 AND 10080)
  AND ("rental_step_minutes" IS NULL OR "rental_step_minutes" BETWEEN 1 AND 1440)
  AND ("booking_cutoff_minutes" IS NULL OR "booking_cutoff_minutes" BETWEEN 0 AND 43200)
  AND ("cancellation_cutoff_minutes" IS NULL OR "cancellation_cutoff_minutes" BETWEEN 0 AND 43200)
  AND ("cancellation_fee_percent" IS NULL OR "cancellation_fee_percent" BETWEEN 0 AND 100)
);
ALTER TABLE "participant_category" ADD CONSTRAINT "participant_category_weight_check" CHECK ("capacity_weight" BETWEEN 0 AND 100);
ALTER TABLE "activity_resource_requirement" ADD CONSTRAINT "activity_resource_requirement_quantity_check" CHECK (
  "quantity" BETWEEN 1 AND 1000 AND (("mode" = 'PER_GROUP') = ("group_size" IS NOT NULL)) AND ("group_size" IS NULL OR "group_size" >= 1)
);
ALTER TABLE "catalog_settings" ADD CONSTRAINT "catalog_settings_minutes_check" CHECK (
  "booking_cutoff_minutes" BETWEEN 0 AND 43200 AND "cancellation_cutoff_minutes" BETWEEN 0 AND 43200
);
