-- Second pass: strip any remaining alpha prefix from admission numbers.
--
-- The previous migration only matched the "ADM-YYYY-NNNN" shape, but
-- production also holds "LEGACY-1033" style numbers. Strip everything down to
-- the trailing digits, row by row, bumping a colliding row to the next free
-- number above the highest plain numeric one so the UNIQUE constraint is
-- never violated.

DO $$
DECLARE
  r         RECORD;
  candidate TEXT;
  probe     BIGINT;
BEGIN
  FOR r IN
    SELECT "id",
           "admissionNumber" AS old_value,
           substring("admissionNumber" FROM '([0-9]+)$') AS new_value
    FROM "learners"
    WHERE "admissionNumber" !~ '^[0-9]+$'
      AND "admissionNumber" ~ '[0-9]+$'
    ORDER BY "id"
  LOOP
    candidate := r.new_value;

    IF EXISTS (
      SELECT 1 FROM "learners"
      WHERE "admissionNumber" = candidate AND "id" <> r."id"
    ) THEN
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
