-- ADR-0012: organizations are PROVIDER or AGENCY; Turkey-only (fixed time zone and currency); Turkish-only texts.

CREATE TYPE "organization_kind" AS ENUM ('PROVIDER', 'AGENCY');

ALTER TABLE "organization_profile" ADD COLUMN "kind" "organization_kind";
-- Existing data: organizations that could operate become providers, the others agencies.
UPDATE "organization_profile" SET "kind" = CASE WHEN 'OPERATOR' = ANY("capabilities") THEN 'PROVIDER'::"organization_kind" ELSE 'AGENCY'::"organization_kind" END;
ALTER TABLE "organization_profile" ALTER COLUMN "kind" SET NOT NULL;
ALTER TABLE "organization_profile" DROP CONSTRAINT "organization_profile_capabilities_check";
ALTER TABLE "organization_profile"
  DROP COLUMN "capabilities",
  DROP COLUMN "country",
  DROP COLUMN "time_zone",
  DROP COLUMN "default_currency",
  DROP COLUMN "default_locale";
CREATE INDEX "organization_profile_kind_idx" ON "organization_profile"("kind");

-- Localized JSON texts become plain Turkish text (Turkish value, else the English one).
ALTER TABLE "activity"
  ALTER COLUMN "name" TYPE TEXT USING COALESCE(NULLIF("name"->>'tr', ''), "name"->>'en', ''),
  ALTER COLUMN "description" TYPE TEXT USING NULLIF(COALESCE(NULLIF("description"->>'tr', ''), "description"->>'en'), ''),
  ALTER COLUMN "requirements" TYPE TEXT USING NULLIF(COALESCE(NULLIF("requirements"->>'tr', ''), "requirements"->>'en'), ''),
  ALTER COLUMN "cancellation_policy" TYPE TEXT USING NULLIF(COALESCE(NULLIF("cancellation_policy"->>'tr', ''), "cancellation_policy"->>'en'), '');
ALTER TABLE "participant_category"
  ALTER COLUMN "name" TYPE TEXT USING COALESCE(NULLIF("name"->>'tr', ''), "name"->>'en', '');
ALTER TABLE "catalog_settings"
  ALTER COLUMN "cancellation_policy" TYPE TEXT USING NULLIF(COALESCE(NULLIF("cancellation_policy"->>'tr', ''), "cancellation_policy"->>'en'), '');
