-- CreateTable
CREATE TABLE "activity_price" (
    "id" UUID NOT NULL,
    "organization_id" TEXT NOT NULL,
    "activity_id" UUID NOT NULL,
    "category_code" TEXT,
    "valid_from" DATE,
    "valid_to" DATE,
    "amount_minor" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'TRY',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "activity_price_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "activity_price_organization_id_idx" ON "activity_price"("organization_id");

-- CreateIndex
CREATE INDEX "activity_price_activity_id_idx" ON "activity_price"("activity_id");

-- AddForeignKey
ALTER TABLE "activity_price" ADD CONSTRAINT "activity_price_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity (SPR-005-T003)
ALTER TABLE "activity_price"
  ADD CONSTRAINT "activity_price_amount_check" CHECK ("amount_minor" >= 0),
  ADD CONSTRAINT "activity_price_currency_check" CHECK ("currency" = 'TRY'),
  ADD CONSTRAINT "activity_price_period_check" CHECK (
    ("valid_from" IS NULL AND "valid_to" IS NULL) OR ("valid_from" IS NOT NULL AND "valid_to" IS NOT NULL AND "valid_to" >= "valid_from")
  );
-- One default per activity and category (NULL category = per resource).
CREATE UNIQUE INDEX "activity_price_default_key" ON "activity_price" ("activity_id", (COALESCE("category_code", '')))
  WHERE "valid_from" IS NULL;
-- Dated prices of one category never overlap (btree_gist from the baseline migration).
ALTER TABLE "activity_price" ADD CONSTRAINT "activity_price_no_overlap" EXCLUDE USING gist (
  "activity_id" WITH =,
  (COALESCE("category_code", '')) WITH =,
  daterange("valid_from", "valid_to", '[]') WITH &&
) WHERE ("valid_from" IS NOT NULL);
