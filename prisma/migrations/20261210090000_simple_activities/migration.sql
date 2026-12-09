-- ADR-0015: one activity model (resources × fixed duration at the day's start times) and plain booking numbers.

-- Booking numbers: one platform-wide sequence starting at 1001; existing bookings are numbered in creation order.
CREATE SEQUENCE "booking_number_seq" AS INTEGER START 1001;
ALTER TABLE "booking" ADD COLUMN "number" INTEGER;
UPDATE "booking" b SET "number" = n.num
FROM (SELECT "id", 1000 + row_number() OVER (ORDER BY "created_at", "id") AS num FROM "booking") n
WHERE b."id" = n."id";
SELECT setval('booking_number_seq', COALESCE((SELECT max("number") FROM "booking"), 1000));
ALTER TABLE "booking" ALTER COLUMN "number" SET NOT NULL;
ALTER TABLE "booking" ALTER COLUMN "number" SET DEFAULT nextval('booking_number_seq');
ALTER SEQUENCE "booking_number_seq" OWNED BY "booking"."number";
CREATE UNIQUE INDEX "booking_number_key" ON "booking"("number");
DROP INDEX "booking_reference_key";
ALTER TABLE "booking" DROP COLUMN "reference";

-- Activities: every activity is rented by resource count for a fixed duration (rental min = max = step = duration).
-- Fields no longer shown (meeting point, requirements, preparation/buffer, participant limits, policies) are cleared so
-- nothing invisible keeps affecting availability.
UPDATE "activity" SET
  "duration_minutes" = LEAST(COALESCE("duration_minutes", "rental_min_minutes", 60), 1440),
  "booking_mode" = 'RENTAL',
  "booking_unit" = 'RESOURCE',
  "preparation_minutes" = 0,
  "buffer_minutes" = 0,
  "min_participants" = NULL,
  "max_participants_per_booking" = NULL,
  "session_capacity" = NULL,
  "max_participants_per_resource" = NULL,
  "meeting_point" = NULL,
  "requirements" = NULL,
  "confirmation_mode" = 'AUTO',
  "booking_cutoff_minutes" = NULL,
  "cancellation_cutoff_minutes" = NULL,
  "cancellation_policy" = NULL,
  "cancellation_fee_percent" = NULL,
  "opening_hours" = COALESCE("opening_hours", '[{"weekday":1,"open":"09:00","close":"18:00"},{"weekday":2,"open":"09:00","close":"18:00"},{"weekday":3,"open":"09:00","close":"18:00"},{"weekday":4,"open":"09:00","close":"18:00"},{"weekday":5,"open":"09:00","close":"18:00"},{"weekday":6,"open":"09:00","close":"18:00"},{"weekday":7,"open":"09:00","close":"18:00"}]'::jsonb);
UPDATE "activity" SET
  "rental_min_minutes" = "duration_minutes",
  "rental_max_minutes" = "duration_minutes",
  "rental_step_minutes" = "duration_minutes";

-- One pool per activity, one resource per booked unit: keep the pool that was sold (PER_UNIT) or else the first
-- per-person/group pool; extra per-booking pools are dropped.
DELETE FROM "activity_resource_requirement" r
USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "activity_id"
    ORDER BY CASE "mode" WHEN 'PER_UNIT' THEN 0 WHEN 'PER_PARTICIPANT' THEN 1 WHEN 'PER_GROUP' THEN 2 ELSE 3 END, "id"
  ) AS rn
  FROM "activity_resource_requirement"
) k
WHERE r."id" = k."id" AND k.rn > 1;
UPDATE "activity_resource_requirement" SET "mode" = 'PER_UNIT', "quantity" = 1, "group_size" = NULL;

-- An activity without a pool can no longer be sold.
UPDATE "activity" a SET "status" = 'DRAFT'
WHERE a."status" = 'ACTIVE'
  AND NOT EXISTS (SELECT 1 FROM "activity_resource_requirement" r WHERE r."activity_id" = a."id");

-- Open change requests made under the per-person model (no vehicle count) cannot be approved under the new one: close
-- them as expired and give back what they hold (their extra allocations and the session seats they added).
WITH closed AS (
  UPDATE "booking_change"
  SET "status" = 'EXPIRED', "decision_reason" = 'Aktivite modeli değişti (ADR-0015)', "decided_at" = now()
  WHERE "status" = 'PENDING' AND "units" = 0
  RETURNING "id", "session_id", "held_seats"
), released AS (
  UPDATE "resource_allocation" a SET "released_at" = now()
  FROM closed c
  WHERE a."change_id" = c."id" AND a."released_at" IS NULL
  RETURNING a."id"
)
UPDATE "activity_session" s
SET "booked_seats" = GREATEST(s."booked_seats" - x.seats, 0)
FROM (
  SELECT "session_id", sum("held_seats")::int AS seats FROM closed
  WHERE "session_id" IS NOT NULL AND "held_seats" > 0
  GROUP BY "session_id"
) x
WHERE s."id" = x."session_id";

-- Participant categories, schedules and unused sessions belong to the retired models. Sessions that bookings or change
-- requests point at stay as history.
DELETE FROM "participant_category";
DELETE FROM "schedule";
DELETE FROM "activity_session" s
WHERE NOT EXISTS (SELECT 1 FROM "booking" b WHERE b."session_id" = s."id")
  AND NOT EXISTS (SELECT 1 FROM "booking_change" c WHERE c."session_id" = s."id");
