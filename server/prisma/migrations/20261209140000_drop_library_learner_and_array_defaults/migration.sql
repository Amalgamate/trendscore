-- Aligns the database with schema.prisma where the two had drifted apart.
--
-- The drift is bidirectional and every fix below is a no-op where the change
-- is already in place, so this is safe to run against a database that is
-- already correct (local) and against one that is behind (production).
--
--   1. library_members.learnerId - an earlier migration (20260404) created the
--      column and a UNIQUE index on it; the model was later reworked to key
--      membership on userId and the column was dropped from the schema. It is
--      never written, and a UNIQUE index on a permanently-NULL column buys
--      nothing. Dropped here rather than left as a trap: any stray INSERT that
--      omits the column succeeds today and would start failing the moment
--      someone backfilled it.
--   2. users.roles and apps.dependencies - the schema defaults them to an empty
--      array; some databases have them nullable. Both are only ever read as
--      arrays, so normalise the NULLs first.
--   3. fee_structures.grade / fee_structures.term - nullable in the schema (a
--      structure with no grade applies to the whole school). Some databases
--      still have them NOT NULL, which blocks "all grades" structures.

-- ---------------------------------------------------------------------------
-- 1. library_members.learnerId
-- ---------------------------------------------------------------------------

DROP INDEX IF EXISTS "library_members_learnerId_key";
DROP INDEX IF EXISTS "library_members_learnerId_idx";
ALTER TABLE "library_members" DROP COLUMN IF EXISTS "learnerId";

-- ---------------------------------------------------------------------------
-- 2. Array defaults
-- ---------------------------------------------------------------------------

UPDATE "users" SET "roles" = ARRAY[]::"UserRole"[] WHERE "roles" IS NULL;
ALTER TABLE "users" ALTER COLUMN "roles" SET DEFAULT ARRAY[]::"UserRole"[];
ALTER TABLE "users" ALTER COLUMN "roles" SET NOT NULL;

UPDATE "apps" SET "dependencies" = ARRAY[]::TEXT[] WHERE "dependencies" IS NULL;
ALTER TABLE "apps" ALTER COLUMN "dependencies" SET DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "apps" ALTER COLUMN "dependencies" SET NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. fee_structures scope
-- ---------------------------------------------------------------------------

ALTER TABLE "fee_structures" ALTER COLUMN "grade" DROP NOT NULL;
ALTER TABLE "fee_structures" ALTER COLUMN "term" DROP NOT NULL;
