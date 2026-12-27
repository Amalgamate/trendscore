# TrendSCORE finance fix checklist

Approved 22 December 2026. Tick a work item only when its "Done when" is true. Boxes C1–C7 are ticked by `npm run audit:finance` (run from `server/`); do not tick them by hand.

Agreed rules: extra money is family credit; payments clear the oldest invoice first; fee income is recorded at invoicing, dated to its term (accountant to confirm); old records are fixed with correction entries, never edits.

Short paths below are inside `server/src/`.

## System checks (last audit run)

- [ ] C1 Every posted entry has equal debits and credits
- [ ] C2 Receivables in the books equal open invoice balances, including sponsor
- [ ] C3 Family credit in the books equals unused money on payments
- [ ] C4 Every invoice, payment, waiver and reversal has its book entry
- [ ] C5 Each invoice balance equals billed − paid − waived, never below zero
- [ ] C6 No M-Pesa code appears twice
- [ ] C7 No invoice bills a brought-forward balance again
- [ ] C8 (manual) Cash, bank and M-Pesa agree with counts and statements

C3 and C5 test how data is stored today; update the checker when step 2.2 changes it.

## Phase 0: Protect and measure

- [ ] 0.1 Back up each school's database and restore it to a test copy. Done when: the copy opens and its totals match live.
- [ ] 0.2 Search server logs for `[DarajaVerify]`; compare the Safaricom statement with payments in the system. Done when: every missing receipt is listed.
- [ ] 0.3 Read-only checker (`server/scripts/audit-finance.js`). Done when: it has run against a real database. (Built and tested on sample data only.)
- [ ] 0.4 Run the checker on each school. Done when: each school's block with baseline totals is at the bottom of this file.

## Phase 1: Stop the damage

- [ ] 1.1 Callbacks. Files: `middleware/daraja-verify.middleware.ts`, `middleware/daraja-ip-allowlist.middleware.ts`, `routes/mpesa.routes.ts`, `services/daraja.service.ts`. Steps: secret token in each callback URL; trust only the proxy's client IP; narrow the IP list; confirm with Safaricom before posting; re-register C2B URLs. Done when: a real small payment posts and a forged one is refused.
- [ ] 1.2 Disable resets and risky imports. Files: `routes/fee.routes.ts`, `controllers/fee.controller.ts`, `routes/bulk/fees.bulk.ts`. Steps: remove `/invoices/reset`, `/maintenance/reset-all`, `upload-balances`, `upload-transport`, `upload-waivers` and their buttons. Done when: each returns 404.
- [ ] 1.3 Payout timeouts. Files: `controllers/mpesa.controller.ts`, `services/mpesa.service.ts`, `services/refund.service.ts`. Steps: keep timed-out payouts pending; accept a late result; reserve refund payouts like salaries. Done when: a timeout then retry is refused.
- [ ] 1.4 Duplicates and self-approval. Files: `controllers/fee.controller.ts`, `controllers/feeWaiver.controller.ts`, `controllers/learnerFeeConfiguration.controller.ts`, `routes/bulk/fees.bulk.ts`, `prisma/schema.prisma`. Steps: reject a repeated M-Pesa code (unique index after old duplicates are cleared); approver must differ from requester; approve only if still pending. Done when: tests for all three are refused.
- [ ] 1.5 Protect history. File: `server/prisma/schema.prisma`. Steps: change cascade delete to restrict on invoices, payments, waivers and refunds; add a migration. Done when: deleting a learner with invoices fails.

## Phase 2: One correct money engine

- [ ] 2.1 Bill the current term only. Files: `services/fee.service.ts`, `controllers/fee.controller.ts`, `services/learnerFeeConfiguration.service.ts`, fee screens in `src/`. Done when: Term 1 unpaid 10,000 plus Term 2 fee 10,000 shows a balance of 20,000.
- [ ] 2.2 One payment per receipt, with a new allocation table (oldest first; remainder is family credit). Done when: one payment can settle two invoices and leave credit.
- [ ] 2.3 One posting function: payment, allocation and book entry in one transaction. Done when: a forced posting failure saves nothing.
- [ ] 2.4 One reversal function for reversals, refunds and cancellations; money leaves the books only on confirmed payout. Done when: transport, sponsor and credit are all restored in tests.
- [ ] 2.5 Waivers, invoice edits and revisions post in the same transaction. Done when: C4 and C5 pass after each.
- [ ] 2.6 Move manual entry, mark-paid, STK, paybill, unmatched, imports and sibling transfers to the engine; delete the old code. Done when: only the engine creates payments.

## Phase 3: Correct existing data (one school at a time)

Do not remove a brought-forward amount that has no earlier invoice: it is the only record of that debt.

- [ ] 3.1 Preview script on a copy. Done when: each learner's balance before and after is listed.
- [ ] 3.2 Remove double billing, move payments to the right invoices, post dated correction entries; delete nothing. Done when: C1–C7 pass on the copy.
- [ ] 3.3 Sign-off by Gaku and the school's accountant, then run live. Done when: C1–C7 pass on live.

## Phase 4: Complete the accounting

- [ ] 4.1 Separate M-Pesa, bank, cash and unmatched-money accounts. Done when: every payment method posts to its own account.
- [ ] 4.2 Reconciliation matches book entries. Done when: a month's statement agrees to the books.
- [ ] 4.3 Term locking and year-end closing. Done when: posting to a locked term fails and the balance sheet balances across two years.
- [ ] 4.4 Supplier bills; expense approval and voiding. Done when: a bill can be entered, approved, paid and voided.
- [ ] 4.5 Payroll books gross pay, deductions owed and employer share; payment recorded only when made; rates in settings. Done when: a sample payslip matches the accountant's figures.
- [ ] 4.6 Fix reports and dashboard totals. Done when: they exclude reversed payments and agree with the books.

## Phase 5: Simplify and prove

- [ ] 5.1 Split the fee controller; remove unused code (search before deleting). Done when: the build and tests pass.
- [ ] 5.2 Full-cycle tests: bill, part-pay, overpay, waive, refund, reverse, next term. Done when: all pass.
- [ ] 5.3 Pilot one school for a month. Done when: C1–C8 pass all month.

## Audit results

Written by the checker, one block per database.
