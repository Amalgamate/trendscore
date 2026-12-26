-- Parent advance fee credits are stored as auditable movements, separately
-- from invoices. Refund requests may refer to either an invoice payment or
-- an advance-credit balance.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'PaymentMethod'
      AND e.enumlabel = 'ADVANCE_CREDIT'
  ) THEN
    ALTER TYPE "PaymentMethod" ADD VALUE 'ADVANCE_CREDIT';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regtype('"ParentFeeCreditScope"') IS NULL THEN
    CREATE TYPE "ParentFeeCreditScope" AS ENUM ('LEARNER', 'FAMILY');
  END IF;
  IF to_regtype('"ParentFeeCreditEntryType"') IS NULL THEN
    CREATE TYPE "ParentFeeCreditEntryType" AS ENUM ('DEPOSIT', 'APPLICATION', 'REFUND', 'REFUND_REVERSAL');
  END IF;
END $$;

ALTER TABLE "refunds"
  ALTER COLUMN "paymentId" DROP NOT NULL,
  ALTER COLUMN "invoiceId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "advanceCreditParentId" TEXT,
  ADD COLUMN IF NOT EXISTS "advanceCreditScope" "ParentFeeCreditScope";

CREATE TABLE IF NOT EXISTS "parent_fee_credit_entries" (
  "id" TEXT NOT NULL,
  "parentUserId" TEXT NOT NULL,
  "learnerId" TEXT,
  "invoiceId" TEXT,
  "mpesaTransactionId" TEXT,
  "feePaymentId" TEXT,
  "refundId" TEXT,
  "scope" "ParentFeeCreditScope" NOT NULL,
  "entryType" "ParentFeeCreditEntryType" NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "reference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "parent_fee_credit_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "parent_fee_credit_entries_mpesaTransactionId_key"
  ON "parent_fee_credit_entries"("mpesaTransactionId");
CREATE UNIQUE INDEX IF NOT EXISTS "parent_fee_credit_entries_feePaymentId_key"
  ON "parent_fee_credit_entries"("feePaymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "parent_fee_credit_entries_refundId_entryType_key"
  ON "parent_fee_credit_entries"("refundId", "entryType");
CREATE INDEX IF NOT EXISTS "parent_fee_credit_entries_parentUserId_scope_learnerId_idx"
  ON "parent_fee_credit_entries"("parentUserId", "scope", "learnerId");
CREATE INDEX IF NOT EXISTS "parent_fee_credit_entries_invoiceId_idx"
  ON "parent_fee_credit_entries"("invoiceId");
CREATE INDEX IF NOT EXISTS "parent_fee_credit_entries_refundId_idx"
  ON "parent_fee_credit_entries"("refundId");
CREATE INDEX IF NOT EXISTS "refunds_advanceCreditParentId_advanceCreditScope_status_idx"
  ON "refunds"("advanceCreditParentId", "advanceCreditScope", "status");

DO $$
DECLARE
  spec RECORD;
BEGIN
  FOR spec IN
    SELECT * FROM (VALUES
      ('parent_fee_credit_entries', 'parentUserId', 'users', 'id', 'RESTRICT'),
      ('parent_fee_credit_entries', 'learnerId', 'learners', 'id', 'RESTRICT'),
      ('parent_fee_credit_entries', 'invoiceId', 'fee_invoices', 'id', 'SET NULL'),
      ('parent_fee_credit_entries', 'mpesaTransactionId', 'MpesaTransaction', 'id', 'SET NULL'),
      ('parent_fee_credit_entries', 'feePaymentId', 'fee_payments', 'id', 'SET NULL'),
      ('parent_fee_credit_entries', 'refundId', 'refunds', 'id', 'SET NULL'),
      ('refunds', 'advanceCreditParentId', 'users', 'id', 'RESTRICT')
    ) AS relations(child_table, child_column, parent_table, parent_column, on_delete)
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_constraint c
      JOIN pg_attribute child_col
        ON child_col.attrelid = c.conrelid
       AND child_col.attnum = c.conkey[1]
      JOIN pg_attribute parent_col
        ON parent_col.attrelid = c.confrelid
       AND parent_col.attnum = c.confkey[1]
      WHERE c.contype = 'f'
        AND cardinality(c.conkey) = 1
        AND cardinality(c.confkey) = 1
        AND c.conrelid = format('public.%I', spec.child_table)::regclass
        AND c.confrelid = format('public.%I', spec.parent_table)::regclass
        AND child_col.attname = spec.child_column
        AND parent_col.attname = spec.parent_column
    ) THEN
      CONTINUE;
    END IF;

    EXECUTE format(
      'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I.%I (%I) ON DELETE %s ON UPDATE CASCADE',
      'public',
      spec.child_table,
      spec.child_table || '_' || spec.child_column || '_fkey',
      spec.child_column,
      'public',
      spec.parent_table,
      spec.parent_column,
      spec.on_delete
    );
  END LOOP;
END $$;
