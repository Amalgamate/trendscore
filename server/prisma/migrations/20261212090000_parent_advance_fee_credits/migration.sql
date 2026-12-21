-- Parent advance fee credits are stored as auditable movements, separately
-- from invoices. Refund requests may refer to either an invoice payment or
-- an advance-credit balance.

ALTER TYPE "PaymentMethod" ADD VALUE 'ADVANCE_CREDIT';

CREATE TYPE "ParentFeeCreditScope" AS ENUM ('LEARNER', 'FAMILY');
CREATE TYPE "ParentFeeCreditEntryType" AS ENUM ('DEPOSIT', 'APPLICATION', 'REFUND', 'REFUND_REVERSAL');

ALTER TABLE "refunds"
  ALTER COLUMN "paymentId" DROP NOT NULL,
  ALTER COLUMN "invoiceId" DROP NOT NULL,
  ADD COLUMN "advanceCreditParentId" TEXT,
  ADD COLUMN "advanceCreditScope" "ParentFeeCreditScope";

CREATE TABLE "parent_fee_credit_entries" (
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

CREATE UNIQUE INDEX "parent_fee_credit_entries_mpesaTransactionId_key"
  ON "parent_fee_credit_entries"("mpesaTransactionId");
CREATE UNIQUE INDEX "parent_fee_credit_entries_feePaymentId_key"
  ON "parent_fee_credit_entries"("feePaymentId");
CREATE UNIQUE INDEX "parent_fee_credit_entries_refundId_entryType_key"
  ON "parent_fee_credit_entries"("refundId", "entryType");
CREATE INDEX "parent_fee_credit_entries_parentUserId_scope_learnerId_idx"
  ON "parent_fee_credit_entries"("parentUserId", "scope", "learnerId");
CREATE INDEX "parent_fee_credit_entries_invoiceId_idx"
  ON "parent_fee_credit_entries"("invoiceId");
CREATE INDEX "parent_fee_credit_entries_refundId_idx"
  ON "parent_fee_credit_entries"("refundId");
CREATE INDEX "refunds_advanceCreditParentId_advanceCreditScope_status_idx"
  ON "refunds"("advanceCreditParentId", "advanceCreditScope", "status");

ALTER TABLE "parent_fee_credit_entries"
  ADD CONSTRAINT "parent_fee_credit_entries_parentUserId_fkey"
    FOREIGN KEY ("parentUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "parent_fee_credit_entries_learnerId_fkey"
    FOREIGN KEY ("learnerId") REFERENCES "learners"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "parent_fee_credit_entries_invoiceId_fkey"
    FOREIGN KEY ("invoiceId") REFERENCES "fee_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "parent_fee_credit_entries_mpesaTransactionId_fkey"
    FOREIGN KEY ("mpesaTransactionId") REFERENCES "MpesaTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "parent_fee_credit_entries_feePaymentId_fkey"
    FOREIGN KEY ("feePaymentId") REFERENCES "fee_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "parent_fee_credit_entries_refundId_fkey"
    FOREIGN KEY ("refundId") REFERENCES "refunds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_advanceCreditParentId_fkey"
    FOREIGN KEY ("advanceCreditParentId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
