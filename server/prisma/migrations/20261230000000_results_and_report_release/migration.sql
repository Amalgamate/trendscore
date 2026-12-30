-- Summative results release + issued report snapshots.
--
-- resultsReleasedAt/By gate whether a parent can see a summative test's results.
-- issued_reports freezes the exact report payload a parent/learner was shown at
-- the moment it was issued, so later edits to marks cannot silently rewrite an
-- already-issued report card.

ALTER TABLE "summative_tests"
  ADD COLUMN IF NOT EXISTS "resultsReleasedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "resultsReleasedBy" TEXT;

CREATE TABLE IF NOT EXISTS "issued_reports" (
    "id" TEXT NOT NULL,
    "learnerId" TEXT NOT NULL,
    "term" "Term" NOT NULL,
    "academicYear" INTEGER NOT NULL,
    "payload" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "issuedBy" TEXT NOT NULL,
    CONSTRAINT "issued_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "issued_reports_learnerId_term_academicYear_key"
ON "issued_reports"("learnerId", "term", "academicYear");
