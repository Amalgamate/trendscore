-- Link schemes of work to the KICD curriculum catalogue and give each week
-- real dates, so planned-vs-taught can be computed instead of guessed.
--
-- Also repairs the schemes_of_work identity key: it ignored classId, so a
-- teacher with two streams of the same subject could only ever keep one
-- scheme. classKey backfills from classId (empty string = whole grade).

-- 1. Week-level curriculum link and dates.
ALTER TABLE "scheme_of_work_weeks"
  ADD COLUMN IF NOT EXISTS "weekStartDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "weekEndDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "curriculumSubStrandId" TEXT,
  ADD COLUMN IF NOT EXISTS "curriculumOutcomeIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "taughtAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "scheme_of_work_weeks_curriculumSubStrandId_idx"
  ON "scheme_of_work_weeks"("curriculumSubStrandId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'scheme_of_work_weeks_curriculumSubStrandId_fkey'
  ) THEN
    ALTER TABLE "scheme_of_work_weeks"
      ADD CONSTRAINT "scheme_of_work_weeks_curriculumSubStrandId_fkey"
      FOREIGN KEY ("curriculumSubStrandId") REFERENCES "curriculum_sub_strands"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. Scheme-level class key.
ALTER TABLE "schemes_of_work"
  ADD COLUMN IF NOT EXISTS "classKey" TEXT NOT NULL DEFAULT '';

UPDATE "schemes_of_work"
   SET "classKey" = COALESCE("classId", '')
 WHERE "classKey" = '' AND "classId" IS NOT NULL;

-- 3. Replace the old identity key (duplicate constraint + duplicate index).
--    Old rows may collide on the new key; keep the most recent and archive the rest.
WITH ranked AS (
  SELECT "id",
         ROW_NUMBER() OVER (
           PARTITION BY "teacherId", "grade", "learningArea", "term", "academicYear", "classKey"
           ORDER BY "updatedAt" DESC, "id"
         ) AS rn
    FROM "schemes_of_work"
)
UPDATE "schemes_of_work" s
   SET "archived" = true
  FROM ranked r
 WHERE s."id" = r."id" AND r.rn > 1;

DROP INDEX IF EXISTS "schemes_of_work_teacherId_grade_learningArea_term_academic_key";
DROP INDEX IF EXISTS "schemes_of_work_teacherId_grade_learningArea_term_academicYear_key";

CREATE UNIQUE INDEX IF NOT EXISTS "schemes_of_work_identity_key"
  ON "schemes_of_work"("teacherId", "grade", "learningArea", "term", "academicYear", "classKey");

CREATE INDEX IF NOT EXISTS "schemes_of_work_academicYear_term_status_idx"
  ON "schemes_of_work"("academicYear", "term", "status");
