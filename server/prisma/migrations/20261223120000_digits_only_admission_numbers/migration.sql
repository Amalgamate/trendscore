-- Admission numbers are digits only by default. Other formats stay configurable
-- through the school settings (admissionPattern / admissionResetRule).
ALTER TABLE "schools" ALTER COLUMN "admissionPattern" SET DEFAULT '{SEQ}';
ALTER TABLE "schools" ALTER COLUMN "admissionResetRule" SET DEFAULT 'NEVER';

-- Move schools still on the old default. Custom patterns are left alone, and
-- existing learners keep the admission numbers they already have.
UPDATE "schools"
SET "admissionPattern" = '{SEQ}', "admissionResetRule" = 'NEVER'
WHERE "admissionPattern" = 'ADM-{YEAR}-{SEQ}';
