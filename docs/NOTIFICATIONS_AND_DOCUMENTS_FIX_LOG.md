# Notifications and documents: fix log

Updated 29 Dec 2026. Nothing below marked "changed" has been run or tested yet.

## Changed
- Recording a fee payment sent parents two SMS and two WhatsApp messages. The shared trigger is now in-app only when the fee code already messaged the parent.
- Bell alerts added for: single and bulk invoices, single "mark paid", published notices, shared documents.
- Bulk "mark paid", payment reversal, invoice cancellation and fee reminders now alert the parent's bell.
- Payment reversal now posts its ledger entry in the same transaction, restores transport and sponsor balances, and cannot be run twice.
- Document listing, opening and uploading are restricted by role and owner.
- WhatsApp (Baileys): only one process holds the session; others queue into `message_outbox`, sent with random gaps, a daily cap (`WHATSAPP_DAILY_CAP`, default 200) and quiet hours 20:00-07:00.
- Daily birthday alerts (WhatsApp only if `BIRTHDAY_WHATSAPP=true`).

## Communication design
Event in a module -> choose the audience -> bell + push always -> WhatsApp queue where the school allows -> one sender.

## Module alerts (30 Dec 2026, untested)
- Added: HR leave requests and decisions, salary paid, performance reviews; transport route assigned/removed, transport billing, driver assignment.
- [ ] Exam and report card release: the school must decide which action means "released".
- [ ] Library overdue (SMS only). Admissions, timetable, boarding, biometrics, inventory, LMS, duty roster not yet verified.
- [ ] Staff clock-in/out raises a pop-up-flagged alert to every leader each time; consider a daily digest.

## Still to fix
Communication
- [ ] Direct sends from the owning API process still bypass the queue, cap and quiet hours.
- [ ] With several API instances, the QR/status screen may reach an instance that does not own WhatsApp.
- [ ] No opt-out or per-event channel settings; no screen showing queued or failed messages.
- [ ] Phone formatting assumes Kenyan numbers.
- [ ] Staff birthdays need a date of birth on user records.
Fees
- [ ] Check invoices with past reversals: transport or sponsor balances may already be wrong.
- [ ] Reversing a payment that created an overpayment credit: check that the credit is undone.
- [ ] Payments arriving by other routes (e.g. M-Pesa callbacks) have not been checked for alerts.

Not yet checked for alerts
- [ ] Exam and report card release
- [ ] Admissions, transport, timetable, library, leave, payroll

Other notification gaps
- [ ] Scheduled notices do not notify when their date arrives.
- [ ] New notice and document alerts have no link to the item.
- [ ] HR performance reviews send SMS only.
- [ ] No school settings for which events use bell, SMS or WhatsApp.

Documents
- [ ] File links are public to anyone holding them.
- [ ] No learner, type or status on documents, so report cards cannot be filed per child.
- [ ] Downloaded report PDFs are images, not selectable text.
- [ ] A reprinted report uses the currently selected design, not the one issued.

## Local release and attendance follow-up

- Added an explicit head-teacher/admin results release action. Saving marks alone does not release them. A release locks the assessment and triggers the results notification once.
- Added individual report-card issue and a stored copy of report data, template key/version and school branding. The family termly-report view reads the issued copy. Version 1 templates are retained in the frontend registry.
- Added a 17:00 Nairobi staff attendance summary and removed per-clock-event bell messages. Live clock events remain available.
- Library overdue bells now work independently of phone availability and SMS throttling. Inventory requisition decisions alert the requester.
- The new migration must be applied before starting the updated backend. Existing assessments have no release timestamp and existing termly reports have no issued copy. They need explicit release/issue before the corresponding family views show them.
- Timetable change requests, boarding roll-call alerts, LMS notifications and duty reminders already have notification paths. Biometric scans feed attendance; no extra per-scan bell was added. Admissions and the full set of module end-to-end scenarios remain to be verified against a local database.
- No production deployment or live notification delivery was performed.

## Local verification follow-up

- Applied only the additive results/report release migration to the localhost database and regenerated Prisma. Eight unrelated migrations remain pending.
- Restarted the local backend. The health endpoint passed at http://localhost:5000/api/health.
- Wired the admission confirmation bell after learner creation without repeating credential SMS delivery.
- Mocked HR, transport, boarding, timetable and attendance suites passed. Added explicit HR decision/payroll/review and transport driver/removal notification assertions.
- Live parent/teacher bell delivery was not exercised with real accounts. Existing test fixtures emitted warnings about missing mocked presence models and timetable mirror data.
