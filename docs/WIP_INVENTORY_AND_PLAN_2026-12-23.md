# WIP inventory & finish plan — 2026-12-23

State of `main` at the time of this audit:

- `HEAD` = `fbe44b1f` (local) — **duplicate** of origin's `f7d15a9c` (#284); identical patch-id.
- Local is **ahead 4 / behind 2** vs `origin/main`.
  - Local-only: `3256fc66` (XP system), `c37aadf8` (cleanup), `39598e1e` (cleanup), `fbe44b1f` (dup of #284).
  - Remote-only: `f7d15a9c` (#284), `0c8920c2` (#285, historical summative results).
  - `origin/main` was deployed to schools 2026-12-23 07:08 UTC (Deploy Schools, success).
- Working tree: **88 tracked files changed** (87 modified, 1 deleted) + **21 untracked entries**
  (≈172 real files; the rest of the 9,488 untracked is `apps/admin_app/.gradle-cache`, 9,317 files).

## Test baseline (run locally, 2026-12-23)

Backend (jest, `ts-jest`, fast isolatedModules config, in-band): **118 suites / 1215 tests pass, 2 skipped (4 tests)**.
Official config needs `NODE_OPTIONS=--max-old-space-size=4096` (as CI does); default heap OOMs.

Frontend (vitest, 40 files under `src/`): **32 files / 170 tests pass, 8 files / 10 tests fail**.

| Failing frontend test | Cause | Attribution |
|---|---|---|
| `useNavigation.juniorTransitionSidebar.test.js` (1) | `TypeError: Cannot read properties of undefined (reading 'id')` at `allNavSections.find(...)` | **Working tree regression** — `} */,` after the commented-out `assessment` block leaves an `undefined` hole in `allNavSections`. |
| `useNavigation.test.js` tutors list (1) | expects `tutors-analysis` item that exists in neither HEAD nor working tree | Pre-existing |
| `AdmissionsPage.test.jsx` DOB input (1) | test queries `[name="dateOfBirth"]`; DatePicker component replaced that input at HEAD | Pre-existing |
| `TeacherLearnerAnalysis.test.jsx` (2) | roster card text missing | Pre-existing (file untouched) |
| `useDashboardMetrics.test.js` (1 file, 0 tests) | suite fails to load | Pre-existing |
| `grades.test.js` (2), `RegisterForm.test.jsx` (2), `AskAIButton.test.jsx` (1) | untouched sources | Pre-existing |

Note: plain `vitest run` (no `include`) also sweeps `server/**/*.test.ts` and
`platform-console/tests` and opens WhatsApp/Baileys sessions; always pass explicit `src/` paths.

## Blockers before pushing (must fix)

1. **Migration idempotency gate will fail.**
   `20261222000000_add_relief_covers/migration.sql` uses bare `CREATE TABLE` /
   `CREATE UNIQUE INDEX` / `CREATE INDEX`. `scripts/ci/check-migration-drift.sh`
   replays new migrations twice, so CI will fail. Add `IF NOT EXISTS` everywhere.
   (`20261223120000_digits_only_admission_numbers` is already idempotent.)
2. **`apps/admin_app/.gradle-cache` is not gitignored** (9,317 files). Add it to
   `apps/admin_app/.gitignore` (and root ignore if desired) before adding `apps/admin_app`.
3. ~~**Stray file** `server/tests/routes/fees.bulk.balances.test.ts.removed`~~ — resolved:
   the test was deleted outright (commit `65c39f05`) and swept into the #291 squash;
   no `.removed` copy remains in the tree.
4. **Nav regression** — remove the trailing comma after `} */,` in
   `src/components/CBCGrading/hooks/useNavigation.js` (or replace with a proper
   comment block that leaves no `undefined` entry).

## Inventory of unfinished work

### A. Finance hardening (FINANCE_CHECKLIST.md, working tree + untracked)

Touched: `middleware/daraja-verify.middleware.ts`, `daraja-ip-allowlist.middleware.ts`,
`routes/mpesa.routes.ts`, `services/daraja.service.ts`, `controllers/mpesa.controller.ts`,
`services/mpesa.service.ts`, `services/refund.service.ts`, `routes/fee.routes.ts`,
`controllers/fee.controller.ts`, `controllers/feeWaiver.controller.ts`,
`routes/bulk/fees.bulk.ts` (1046 lines removed), `services/fee.*`, `services/studentAccount.service.ts`,
`services/admissionNumber.service.ts`, plus frontend `FeeImportModal.jsx`, `fee.api.js`,
`FeeCollectionPage.jsx`, `SystemMaintenancePage.jsx`, etc.
New untracked: `server/src/utils/mpesa-callback-token.ts`, `server/src/services/mpesa-code.service.ts`,
`server/scripts/audit-finance.js`, `server/scripts/add-unique-mpesa-code.sql`,
`server/tests/controllers/fee.duplicates-approvals.test.ts`, `server/tests/routes/mpesa.payout-retry.test.ts`.

Checklist state: Phase 1 items 1.1–1.4 look implemented in code (not verified live);
1.5 (cascade restrict on invoices/payments/waivers/refunds) **not present in the schema diff**.
Phases 2–5 are largely not started.

### B. Learner lifecycle / credentials (untracked modules + controller rewrite)

New: `server/src/services/learnerLifecycle.service.ts` (299 lines),
`learnerCredentials.service.ts` (129), `parentCredentials.service.ts` (242).
New tests: `milestone1.learners.spec.ts`, `milestone2.access.spec.ts`,
`milestone3.lifecycle.spec.ts`, `parentCredentials.service.spec.ts` (all pass).
`learner.controller.ts` rewritten (−185/+157) — wires lifecycle service, role gates
(scholarship authority, guardian contact visibility).
Untracked `server/scripts/diagnose-misplaced-learners.ts`.
**No test coverage for `learnerCredentials.service.ts`.**

### C. Timetable (working tree)

`modules/timetable/*` service/controller/routes + new `schedule-guards.ts`
(clash detection, EAT `todayInNairobi`, `applyReliefCovers`) + new `ReliefCover`
model and migration. Routes add dated relief assign, target-period bounds validation,
leadership-only wipe, etc. Frontend `src/constants/timetable.js`, `TimetableEngineSetup.jsx`.
**No tests for `schedule-guards.ts` / `ReliefCover` assignment (clash logic included).**

### D. Admissions numbers (working tree + untracked migration)

`admissionNumber.service.ts` — digits-only default `{SEQ}`, `NEVER` reset, starts after
highest issued number. Migration `20261223120000_digits_only_admission_numbers`.
Frontend `admissions`-related files changed. Migration is idempotent.

### E. LMS / XP (local commits, not pushed)

`3256fc66 feat: fix XP system` — `lms-achievements.service.ts` (+309), marketplace,
assignment, migration `..._add_xp…`, schema +9. Committed but not pushed and not deployed.

### F. Frontend nav / dashboards / transport / parents (working tree)

`useNavigation.js` (assessment section comment-out, `hideFromSidebar`, new untracked
`useNavigation.juniorTransitionSidebar.test.js`), `PageRouter.jsx`, `Sidebar.jsx`,
`tertiaryNav.js`, dashboards (`SuperAdminDashboard`, `TeacherDashboard`), transport pages,
parent portal pages, `timeFormat.js`, `schoolDataCleanup.js`, `user.api.js` (+2),
`learner.api.js`, `transport.api.js`, report templates, etc.

### G. Untracked Flutter app `apps/admin_app` (62 Dart files, ~0.1.5+6)

Large recovered work; its own `docs/SCREEN_COMPLETION_TRACKER.md` marks most screens
"Partial" or "verification pending". No Flutter SDK in this environment → cannot analyze/build.
Should be split into its own PR, not bundled with finance fixes.

## Concrete plan (ordered)

**Step 1 — make the current work pushable (small, mechanical).**
1. Fix `useNavigation.js` trailing comma → run the two nav tests (expect pass).
2. Add `IF NOT EXISTS` to `add_relief_covers` migration; run `check-migration-drift.sh`
   against a scratch DB (needs `DATABASE_URL`/`DIRECT_URL`).
3. ~~Delete `fees.bulk.balances.test.ts.removed`~~ → deleted with the obsolete test (`65c39f05`).
4. Add `.gradle-cache/` to `apps/admin_app/.gitignore`.
5. Run backend jest with official config (`NODE_OPTIONS=--max-old-space-size=4096`)
   and `npx tsc --noEmit`, `npm run lint`; run frontend tests for the changed files.

**Step 2 — commit in coherent groups (one commit each, on a branch off `origin/main`).**
Because local `main` is ahead 4 / behind 2, don't push local `main` directly:
create a branch from `origin/main`, cherry-pick `3256fc66` (XP), then add working-tree work in groups:
- `fix(nav): restore nav array integrity, hide Junior Transition Centre`
- `feat(learners): lifecycle service, portal credentials, role gates` + milestone specs
- `feat(timetable): dated relief covers, clash guards` + `schedule-guards` tests (add them)
- `fix(admissions): digits-only numbering` + migration
- `fix(finance): callback token, M-Pesa duplicate guard, payout retry, remove bulk balance endpoints` + checklist
- `chore(admin_app): import Flutter admin app` (own PR, after ignore fix)

**Step 3 — tests still missing (write before/with commits).**
- `learnerCredentials.service` (parent/student credential dispatch, never-touch-signed-in)
- `schedule-guards` (`timesOverlap`, `findScheduleClash`, `todayInNairobi`, relief cover clash)
- `learnerLifecycle` exit-status branch coverage beyond milestone3
- Verify checklist 1.1–1.4 behavior end to end (forged callback refused, reset endpoints 404, timeout-then-retry refused, duplicate M-Pesa refused, self-approval refused)

**Step 4 — verify & deploy.**
- CI must run: `typecheck`, `lint`, `jest`, migration drift gate.
- After merge to `main`: wait for Publish Docker Images on the merge SHA, then
  `promote-release.yml` per the runbook (schools one at a time).
- Before production: run `audit:finance` and the M-Pesa unique index script per school
  (after backups) — these are manual per FINANCE_CHECKLIST Phase 0/3.

**Step 5 — remaining checklist (not code-complete).**
- 1.5 cascade → restrict migration (not written).
- Phases 2–5 (one money engine, data corrections, accounting, simplification) — open.

## Existing commits not deployed

- `3256fc66` XP system — committed 2026-12-23, **not on origin, not deployed**.
- `c37aadf8`, `39598e1e` — cleanup commits, local only.
- `fbe44b1f` — duplicate of #284 already merged & deployed; can be dropped when rebasing.
