-- Admission numbers are numeric only: strip the legacy alpha prefix and year
-- from existing learner numbers ("ADM-2026-1036" -> "1036").
--
-- The 20261223120000 migration already moved schools onto the "{SEQ}" pattern
-- but deliberately left existing learner rows alone. This finishes the job.
--
-- Safety:
--  * Only rows shaped like an old prefixed number are touched.
--  * The stripped value is only written when no other learner already holds
--    it, so the UNIQUE constraint can never be violated. A row that would
--    collide is left as-is for an admin to resolve.

WITH candidates AS (
  SELECT
    "id",
    "admissionNumber" AS old_value,
    substring("admissionNumber" FROM '([0-9]+)$') AS new_value
  FROM "learners"
  WHERE "admissionNumber" ~ '^[A-Za-z]+-[0-9]{4}-[0-9]+$'
    AND substring("admissionNumber" FROM '([0-9]+)$') IS NOT NULL
)
UPDATE "learners" AS l
SET "admissionNumber" = c.new_value
FROM candidates c
WHERE l."id" = c."id"
  AND c.new_value <> c.old_value
  AND NOT EXISTS (
    SELECT 1 FROM "learners" AS other
    WHERE other."admissionNumber" = c.new_value
      AND other."id" <> l."id"
  );
