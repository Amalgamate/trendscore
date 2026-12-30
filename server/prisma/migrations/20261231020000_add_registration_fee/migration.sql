-- Registration fee (one-off, billed on a learner's first invoice only).
-- Configured on school settings — not a fee-structure item.
ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "registrationFeeAmount" DECIMAL(10, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "registrationFeeLabel" TEXT NOT NULL DEFAULT 'Registration Fee';
