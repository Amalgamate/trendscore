# TrendSCORE Mobile App Completion Plan

**App:** Flutter school administrator, staff, and tutor companion. The driver app remains separate in `apps/driver_app/`.  
**Baseline:** source recovered from the Cline worktree and copied to `apps/admin_app/`. Existing UI includes school connection/login, role shells, admin dashboard/staff/learners/fees/live feed, tutor timetable/attendance/clock-in/profile, and API repositories.

## Completion standard

Every visible action must either complete against a verified API contract or be clearly unavailable. Success is confirmed by the server and remains visible after reload. Loading, empty, stale, permission-denied, and network-error states are distinct. No sample/default values may masquerade as live school data. Server permissions and tenant isolation remain authoritative.

## Phase 0 — Establish a reproducible baseline

- Record branch/commit, local changes, Flutter/Dart versions, and existing APK metadata.
- Run analyzer and existing tests; record current failures before changing workflows.
- Inventory every screen/action in the four shells as live, partial, placeholder, or inappropriate for the role.
- Keep this README and this plan current as the app moves out of its recovered worktree.

**Gate:** another developer can build the app from this folder and knows what is complete.

## Phase 1 — Security and session correctness (P0)

- Keep normal TLS certificate validation enabled (the blanket certificate bypass has been removed).
- Replace token storage in `SharedPreferences` with platform secure storage; define rotation, expiry, logout, school-switch, and account-switch behavior.
- Verify school host resolution and validation before credentials are sent; do not trust arbitrary user-entered hosts.
- Verify login, `/auth/me`, refresh, logout, OTP, and forced-password-change API behavior.
- Ensure OTP/password-change responses do not leave a partial authenticated session or display the wrong role shell.
- Derive roles/additional roles/permissions from server responses. Audit Super Admin school switching and impersonation, with a clear persistent context and safe restoration.

**Gate:** tested sign-in/session restore/expiry/logout flows, no insecure token storage or tenant crossing.

## Phase 2 — API contracts and trustworthy data (P0)

- Document each repository contract: route, method, parameters/body, response, permission, tenant scope, and matching server source.
- Fix response envelopes and pagination. Do not convert failed requests into empty success states by swallowing errors.
- Remove invented mapper fallbacks such as fabricated guardian/staff names or current dates. Missing metrics display as unavailable, not zero.
- Add consistent loading, retry, empty, error, and last-updated states; preserve cached data only when clearly marked stale.
- Confirm every school identifier resolves to the correct tenant deployment.

**Gate:** every screen's displayed data can be traced to a known server response.

## Phase 3 — Tutor and staff daily workflows (P1)

- Verify class assignments, subject scope, timetable mapping, and current/next-class calculations.
- Verify attendance bulk-write payload, authorized class/subject scope, date/timezone rules, lock behavior, retry/duplicate safety, and reload after save.
- Verify GPS/geofence and clock-in/out contracts; refresh server clock state and never show success before server confirmation.
- Complete staff leave application/history and admin decision notes/status refresh.
- Replace hardcoded profile fields (staff/TSC numbers, subjects, classes, punctuality) with profile/context data.
- Persist biometric preference securely and require biometric verification for local unlock; it must not replace server authentication.
- Make assignments, schemes, and notifications functional only when confirmed APIs support them; otherwise hide or clearly mark them unavailable.

**Gate:** a tutor can complete an assigned school day and verify each write after reload.

## Phase 4 — Administrator core workflows (P1)

- Validate dashboard metric meanings/periods and separate real live-feed data from staff-directory inference or simulation.
- Staff: real search/filter/pagination, profile, onboarding, status, and workload/teaching assignments. Remove fixed sample timetable rows.
- Learners: verify search/pagination/enrollment/detail contracts. Connect guardian call/SMS actions to native intents with real numbers and user confirmation.
- Fees: verify totals and payment permissions/payload; protect against duplicate submissions; refresh totals/receipts after payment. Replace hardcoded “Term 3”; implement actual statement export/share or remove the export action.
- Broadcasts: verify audience resolution, channel support, send permissions, queue/delivery status, and history. Never claim send success without server confirmation.
- Reports: define a limited first set of reports, filters, metric definitions, permissions, and export format. The current summary sheet is not a full report/export implementation.

**Gate:** visible admin writes/exports are server-backed, authorized, auditable, and confirmed.

## Phase 5 — Platform administration and role boundaries (P2)

- Verify Super Admin metrics/school listing use explicit platform APIs and are visibly distinguished from school-scoped data.
- Complete or remove school switch and impersonation based on verified permissions; prevent context confusion and provide safe restore.
- Define staff capability routing by actual role/permissions rather than routing every non-admin account to the same broad shell.
- Handle forbidden routes, role changes, expired sessions, and impersonated sessions consistently.

**Gate:** each role has a reviewed route/capability matrix enforced on the server.

## Phase 6 — UX and release hardening (P2)

- Remove misleading snackbars/dead actions and label unsupported modules accurately. Replace “coming soon” with a clear disabled state or remove until scheduled.
- Add accessible labels, scalable text, contrast/focus checks, tablet layouts, and confirmation for consequential actions.
- Add offline recovery, duplicate-submit protection, field validation, and visible save status.
- Minimize learner/guardian data in local caches and notifications; clear account/tenant data on sign-out or school change.
- Verify app name/icon/version, Android permissions, release signing instructions, startup/resume behavior, and crash handling. Keep keys outside source control.

**Gate:** no misleading control remains in the release candidate.

## Phase 7 — Verification and rollout (P0 release gate)

- Unit tests: response mappers, API envelope handling, tenant host validation, refresh/expiry, role routing, and date/metric calculations.
- Widget tests: role shells, form validation, loading/empty/error/retry states, and confirmed-save feedback.
- Integration tests against a test school: sign-in, restore, attendance save/reload, clock-in/out, leave apply/approve, payment record/reload, allowed enrollment/onboarding, broadcast, sign-out, school switch, impersonation/restore.
- Device checks: Android phone/tablet, weak/offline network, denied location/biometric permissions, token expiry, and background/resume.
- Build debug/release from a clean dependency state; record version, commit, artifact path, and checksum. Roll out internally, then in stages with rollback artifact.

## Priority and dependency order

| Priority | Deliverable | Depends on |
|---|---|---|
| P0 | Reproducible baseline and API map | Existing source inventory |
| P0 | Secure TLS, token, tenant, and auth flows | Confirmed auth/tenant contracts |
| P0 | Truthful errors and data mapping | API map |
| P1 | Tutor attendance, clock, and leave | Authorization and workflow contracts |
| P1 | Staff, learner, and fee correctness | CRUD and finance contracts |
| P2 | Broadcasts and reports | Audience/delivery/report API support |
| P2 | Super Admin context and impersonation | Platform authorization contract |
| P3 | LMS, inventory, transport, advanced analytics | Core workflows stable and APIs confirmed |

For each feature, track owner, screen/action, API sources, permission/tenant scope, implementation, verification evidence, backend dependency, and target release. Do not mark complete because the UI merely displayed a success message.
