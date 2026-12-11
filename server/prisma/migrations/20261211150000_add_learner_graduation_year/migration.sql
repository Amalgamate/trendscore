-- Graduates Registry: stamp the cohort year on a graduated learner so the
-- registry can group them as "Class of <year>". Nullable because only
-- graduated learners carry it, and legacy rows predate the column.
ALTER TABLE "learners" ADD COLUMN "graduationYear" INTEGER;
