-- Type events.term as the Term enum, and add an audit trail for scheme reviews.
--
-- Both halves are defensive: a school database somewhere may hold data this
-- repo has never seen, so every destructive step is guarded.

-- ── 1. events.term: String? -> Term? ─────────────────────────────────────────
-- Surveyed all 17 production school databases first: only 'TERM_1', 'TERM_2',
-- 'TERM_3' and NULL exist. This block still normalises anything unexpected
-- (e.g. 'Term 1', 'term1', 'T1') rather than failing the deploy, and nulls
-- out whatever it cannot confidently map. A dropped term only affects which
-- bucket an event shows under in the annual summary — not the event itself.

-- CreateType is not idempotent; the enum may already exist from a prior run.
-- This must come before the normalisation UPDATE, whose CASE casts to "Term".
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'Term') THEN
    CREATE TYPE "Term" AS ENUM ('TERM_1', 'TERM_2', 'TERM_3');
  END IF;
END $$;

-- Normalise first, while the column is still text.
--
-- The explicit ::text casts matter for idempotency: once the column is the
-- Term enum, TRIM() has no matching overload and the whole statement fails at
-- parse time — the WHERE clause does not save it, because Postgres resolves
-- functions before it evaluates rows. Casting first makes a second run a no-op.
UPDATE "events"
SET "term" = CASE
    WHEN UPPER(REPLACE(REPLACE(TRIM("term"::text), ' ', ''), '_', '')) IN ('TERM1', 'T1', '1') THEN 'TERM_1'::"Term"
    WHEN UPPER(REPLACE(REPLACE(TRIM("term"::text), ' ', ''), '_', '')) IN ('TERM2', 'T2', '2') THEN 'TERM_2'::"Term"
    WHEN UPPER(REPLACE(REPLACE(TRIM("term"::text), ' ', ''), '_', '')) IN ('TERM3', 'T3', '3') THEN 'TERM_3'::"Term"
    ELSE NULL
  END
WHERE "term" IS NOT NULL
  AND "term"::text NOT IN ('TERM_1', 'TERM_2', 'TERM_3');

ALTER TABLE "events"
  ALTER COLUMN "term" TYPE "Term"
  USING ("term"::"Term");

-- ── 2. scheme_of_work_approvals ──────────────────────────────────────────────
-- The scheme's status column is current state; this is how it got there.
-- Without it there is no record of who approved what, when, or why — which is
-- the difference between a workflow and a dropdown.

CREATE TABLE IF NOT EXISTS "scheme_of_work_approvals" (
    "id"         TEXT NOT NULL,
    "schemeId"   TEXT NOT NULL,
    "toStatus"   TEXT NOT NULL,
    "fromStatus" TEXT,
    "actorId"    TEXT,
    "actorRole"  TEXT,
    "comment"    TEXT,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheme_of_work_approvals_pkey" PRIMARY KEY ("id")
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'scheme_of_work_approvals_schemeId_fkey'
  ) THEN
    ALTER TABLE "scheme_of_work_approvals"
      ADD CONSTRAINT "scheme_of_work_approvals_schemeId_fkey"
      FOREIGN KEY ("schemeId") REFERENCES "schemes_of_work"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "scheme_of_work_approvals_schemeId_createdAt_idx"
  ON "scheme_of_work_approvals"("schemeId", "createdAt");

CREATE INDEX IF NOT EXISTS "scheme_of_work_approvals_toStatus_idx"
  ON "scheme_of_work_approvals"("toStatus");

-- ── 3. Backfill one approval row per scheme that already has a decision ──────
-- Existing schemes were reviewed before this table existed. Synthesise a
-- single row from the columns already on the scheme so the history panel is
-- not empty for historical records. Only runs once — the NOT EXISTS guard
-- makes re-running the migration a no-op.

INSERT INTO "scheme_of_work_approvals"
  ("id", "schemeId", "toStatus", "fromStatus", "actorId", "actorRole", "comment", "createdAt")
SELECT
  gen_random_uuid()::text,
  s."id",
  s."status"::text,
  'SUBMITTED',
  s."reviewedBy",
  NULL,
  s."reviewComment",
  COALESCE(s."reviewedAt", s."updatedAt")
FROM "schemes_of_work" s
WHERE s."status" IN ('APPROVED', 'REJECTED')
  AND NOT EXISTS (
    SELECT 1 FROM "scheme_of_work_approvals" a WHERE a."schemeId" = s."id"
  );
