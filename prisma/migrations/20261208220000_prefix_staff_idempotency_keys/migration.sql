-- S7 namespaces idempotency keys per booking party ("own:" = provider staff, "agency:{id}:" = agencies). Every key stored
-- before S7 is a legacy staff key (agency bookings did not exist), whatever its text, even one that already starts with
-- "own:". Prefix each exactly once so a retry across the deployment still finds its booking (no double booking).
-- Prefixing is injective, so the final keys are as unique as before; only intermediate rows of a single UPDATE could
-- collide (legacy "abc" → "own:abc" while legacy "own:abc" is not yet updated). The unique index is therefore rebuilt
-- around the update, with the table locked against writes so no duplicate can slip in meanwhile.
BEGIN;
LOCK TABLE "booking" IN SHARE ROW EXCLUSIVE MODE;
DROP INDEX "booking_organization_id_idempotency_key_key";
UPDATE "booking"
SET "idempotency_key" = 'own:' || "idempotency_key"
WHERE "idempotency_key" IS NOT NULL
  AND "agency_organization_id" IS NULL;
CREATE UNIQUE INDEX "booking_organization_id_idempotency_key_key" ON "booking"("organization_id", "idempotency_key");
COMMIT;
