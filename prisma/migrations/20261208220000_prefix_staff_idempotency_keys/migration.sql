-- S7 namespaces idempotency keys per booking party ("own:" = provider staff, "agency:{id}:" = agencies). Every key stored
-- before S7 is a legacy staff key (agency bookings did not exist), whatever its text, even one that already starts with
-- "own:". Prefix each exactly once so a retry across the deployment still finds its booking (no double booking).
-- Two steps keep the unique (organization_id, idempotency_key) index satisfied after every row: legacy keys "abc" and
-- "own:abc" of one provider become "own:abc" and "own:own:abc" without ever colliding mid-statement.
UPDATE "booking"
SET "idempotency_key" = 'migrating:' || "id"::text || ':' || "idempotency_key"
WHERE "idempotency_key" IS NOT NULL
  AND "agency_organization_id" IS NULL;

UPDATE "booking"
SET "idempotency_key" = 'own:' || substr("idempotency_key", length('migrating:' || "id"::text || ':') + 1)
WHERE "idempotency_key" LIKE 'migrating:%';
