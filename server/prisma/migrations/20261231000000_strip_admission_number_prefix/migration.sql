-- Admission numbers are numeric only: strip the legacy alpha prefix and year
-- from existing learner numbers ("ADM-2026-1036" -> "1036").
--
-- The 20261223120000 migration already moved schools onto the "{SEQ}" pattern
-- but deliberately left existing learner rows alone. This finishes the job.
--
-- Safety:
--  * Only rows shaped like an old prefixed number are touched.
--  * When the stripped value is already taken by another learner (production
--    has a plain "1000" alongside "ADM-2026-1000"), the colliding row is moved
--    to the next free number above the highest issued instead of aborting —
--    the UNIQUE constraint can never be violated.

DO $$
DECLARE
  r        RECORD;
  candidate TEXT;
  probe    INTEGER;
BEGIN
  FOR r IN
    SELECT "id",
           "admissionNumber" AS old_value,
           substring("admissionNumber" FROM '([0-9]+)$') AS new_value
    FROM "learners"
    WHERE "admissionNumber" ~ '^[A-Za-z]+-[0-9]{4}-[0-9]+$'
      AND substring("admissionNumber" FROM '([0-9]+)$') IS NOT NULL
    ORDER BY "id"
  LOOP
    candidate := r.new_value;

    IF EXISTS (
      SELECT 1 FROM "learners"
      WHERE "admissionNumber" = candidate AND "id" <> r."id"
    ) THEN
      -- Collision: take the next free number after the highest numeric
      -- admission number already in use.
      SELECT COALESCE(MAX(CASE WHEN "admissionNumber" ~ '^[0-9]+$'
                               THEN "admissionNumber"::bigint END), 0) + 1
        INTO probe
        FROM "learners";

      LOOP
        candidate := probe::text;
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM "learners"
          WHERE "admissionNumber" = candidate AND "id" <> r."id"
        );
        probe := probe + 1;
      END LOOP;
    END IF;

    UPDATE "learners" SET "admissionNumber" = candidate WHERE "id" = r."id";
  END LOOP;
END $$;
