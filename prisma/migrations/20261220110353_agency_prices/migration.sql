-- CreateTable
CREATE TABLE "agency_price" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "agency_organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "unit_price_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'TRY',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agency_price_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "agency_price_organization_id_agency_organization_id_activit_key" ON "agency_price"("organization_id", "agency_organization_id", "activity_id");

-- AddForeignKey
ALTER TABLE "agency_price" ADD CONSTRAINT "agency_price_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prices are kuruş, never negative (MAX_TOTAL_MINOR is enforced by the API).
ALTER TABLE "agency_price" ADD CONSTRAINT "agency_price_unit_price_minor_check" CHECK ("unit_price_minor" >= 0);
