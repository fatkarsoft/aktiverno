-- CreateEnum
CREATE TYPE "booking_status" AS ENUM ('PENDING', 'CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "booking" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "agency_organization_id" TEXT,
    "activity_id" UUID NOT NULL,
    "session_id" UUID,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "booking_status" NOT NULL,
    "seats" INTEGER NOT NULL DEFAULT 0,
    "units" INTEGER NOT NULL DEFAULT 0,
    "participants" INTEGER NOT NULL DEFAULT 0,
    "lead_guest_name" TEXT NOT NULL,
    "lead_guest_phone" TEXT NOT NULL,
    "pickup_info" TEXT,
    "notes" TEXT,
    "agency_reference" TEXT,
    "currency" CHAR(3) NOT NULL DEFAULT 'TRY',
    "list_total_minor" INTEGER NOT NULL,
    "total_minor" INTEGER NOT NULL,
    "hold_expires_at" TIMESTAMPTZ(3),
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(3),
    "created_by_user_id" TEXT NOT NULL,
    "idempotency_key" TEXT,
    "request_hash" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_line" (
    "id" UUID NOT NULL,
    "booking_id" UUID NOT NULL,
    "category_code" TEXT,
    "category_name" TEXT,
    "quantity" INTEGER NOT NULL,
    "capacity_weight" INTEGER NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,

    CONSTRAINT "booking_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_allocation" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "booking_id" UUID NOT NULL,
    "pool_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "released_at" TIMESTAMPTZ(3),

    CONSTRAINT "resource_allocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "booking_reference_key" ON "booking"("reference");

-- CreateIndex
CREATE INDEX "booking_organization_id_starts_at_idx" ON "booking"("organization_id", "starts_at");

-- CreateIndex
CREATE INDEX "booking_organization_id_status_idx" ON "booking"("organization_id", "status");

-- CreateIndex
CREATE INDEX "booking_session_id_idx" ON "booking"("session_id");

-- CreateIndex
CREATE INDEX "booking_agency_organization_id_created_at_idx" ON "booking"("agency_organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "booking_organization_id_idempotency_key_key" ON "booking"("organization_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "booking_line_booking_id_idx" ON "booking_line"("booking_id");

-- CreateIndex
CREATE INDEX "resource_allocation_pool_id_starts_at_ends_at_idx" ON "resource_allocation"("pool_id", "starts_at", "ends_at");

-- CreateIndex
CREATE INDEX "resource_allocation_booking_id_idx" ON "resource_allocation"("booking_id");

-- AddForeignKey
ALTER TABLE "booking" ADD CONSTRAINT "booking_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "activity_session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_line" ADD CONSTRAINT "booking_line_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_allocation" ADD CONSTRAINT "resource_allocation_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_allocation" ADD CONSTRAINT "resource_allocation_pool_id_fkey" FOREIGN KEY ("pool_id") REFERENCES "resource_pool"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Integrity (SPR-006)
ALTER TABLE "booking"
  ADD CONSTRAINT "booking_range_check" CHECK ("ends_at" > "starts_at"),
  ADD CONSTRAINT "booking_counts_check" CHECK ("seats" >= 0 AND "units" >= 0 AND "participants" >= 0),
  ADD CONSTRAINT "booking_amounts_check" CHECK ("list_total_minor" >= 0 AND "total_minor" >= 0),
  ADD CONSTRAINT "booking_currency_check" CHECK ("currency" = 'TRY');
ALTER TABLE "booking_line"
  ADD CONSTRAINT "booking_line_check" CHECK ("quantity" > 0 AND "capacity_weight" >= 0 AND "unit_price_minor" >= 0);
ALTER TABLE "resource_allocation"
  ADD CONSTRAINT "resource_allocation_check" CHECK ("quantity" > 0 AND "ends_at" > "starts_at");
-- Active allocations overlapping a range are looked up per pool.
CREATE INDEX "resource_allocation_active_idx" ON "resource_allocation" ("pool_id", "starts_at", "ends_at") WHERE "released_at" IS NULL;
