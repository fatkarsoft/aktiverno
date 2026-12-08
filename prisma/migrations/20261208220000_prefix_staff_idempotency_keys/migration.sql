-- S7 namespaces idempotency keys per booking party ("own:" = provider staff, "agency:{id}:" = agencies). Keys stored before
-- that were staff keys without a prefix; prefix them so a retry across the deployment still finds its booking (no double booking).
UPDATE "booking"
SET "idempotency_key" = 'own:' || "idempotency_key"
WHERE "idempotency_key" IS NOT NULL
  AND "agency_organization_id" IS NULL
  AND "idempotency_key" NOT LIKE 'own:%';
