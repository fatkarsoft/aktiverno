-- CreateEnum
CREATE TYPE "resource_unit_status" AS ENUM ('ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "unavailability_reason" AS ENUM ('MAINTENANCE', 'BREAKDOWN', 'OTHER');

-- CreateTable
CREATE TABLE "resource_pool" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "tracks_units" BOOLEAN NOT NULL DEFAULT false,
    "archived_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resource_pool_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_unit" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "pool_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "status" "resource_unit_status" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "resource_unit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_unavailability" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "pool_id" UUID NOT NULL,
    "unit_id" UUID,
    "quantity" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "reason" "unavailability_reason" NOT NULL,
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_unavailability_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "resource_pool_organization_id_idx" ON "resource_pool"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "resource_pool_organization_id_name_key" ON "resource_pool"("organization_id", "name");

-- CreateIndex
CREATE INDEX "resource_unit_organization_id_idx" ON "resource_unit"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "resource_unit_pool_id_code_key" ON "resource_unit"("pool_id", "code");

-- CreateIndex
CREATE INDEX "resource_unavailability_pool_id_starts_at_ends_at_idx" ON "resource_unavailability"("pool_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "resource_unavailability_organization_id_idx" ON "resource_unavailability"("organization_id");

-- AddForeignKey
ALTER TABLE "resource_unit" ADD CONSTRAINT "resource_unit_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "resource_pool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "resource_pool"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "resource_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Invariants (BR-CAP, FR-RES): non-negative quantities, positive unavailability, valid ranges; a unit window is one unit.
ALTER TABLE "resource_pool" ADD CONSTRAINT "resource_pool_quantity_check" CHECK ("quantity" >= 0);
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_quantity_check" CHECK ("quantity" > 0);
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_period_check" CHECK ("ends_at" > "starts_at");
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_unit_quantity_check" CHECK ("unit_id" IS NULL OR "quantity" = 1);
-- A unit cannot have two overlapping unavailability windows (btree_gist from the baseline migration).
ALTER TABLE "resource_unavailability" ADD CONSTRAINT "resource_unavailability_unit_no_overlap"
  EXCLUDE USING gist ("unit_id" WITH =, tstzrange("starts_at", "ends_at") WITH &&) WHERE ("unit_id" IS NOT NULL);
