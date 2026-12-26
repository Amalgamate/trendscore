-- Inactive student balances.
--
-- Invoices that leave the active fee roll (a learner graduated, dropped out or
-- was otherwise archived) keep their row so the charge stays auditable, but
-- they are marked archivedReason = 'INACTIVE_STUDENT_BALANCE'. Only the
-- genuinely-owed carry-forward (if any) survives on that invoice; the rest of
-- the charge is reversed.

ALTER TABLE "fee_invoices"
  ADD COLUMN IF NOT EXISTS "archivedReason" TEXT;
