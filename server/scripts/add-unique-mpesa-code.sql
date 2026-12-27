-- Finance checklist 1.4: one M-Pesa code, one live payment.
-- NOT a Prisma migration on purpose. Run by hand, per school database, only after:
--   1. a backup (checklist 0.1),
--   2. the query below returns no rows,
--   3. the STK and C2B callbacks handle a code that staff already entered by hand.

-- Step 1: existing duplicates. Must return nothing.
SELECT upper(trim("referenceNumber")) AS mpesa_code,
       count(*) AS times,
       array_agg("receiptNumber") AS receipts
FROM fee_payments
WHERE "paymentMethod" = 'MPESA' AND archived = false AND trim("referenceNumber") <> ''
GROUP BY 1
HAVING count(*) > 1;

-- Step 2: add the index.
CREATE UNIQUE INDEX IF NOT EXISTS fee_payments_live_mpesa_code_key
ON fee_payments (upper(trim("referenceNumber")))
WHERE "paymentMethod" = 'MPESA' AND archived = false AND trim("referenceNumber") <> '';
