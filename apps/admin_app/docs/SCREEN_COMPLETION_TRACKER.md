# Screen Completion Tracker

Statuses describe the current repository implementation, not a product promise. “Partial” means a useful screen exists but at least one visible workflow, role rule, or data state still needs completion.

## Shared access

| Screen / flow | Status | Remaining work |
|---|---|---|
| Connect School | Partial | Validate host allowlist/TLS and confirm school resolver behavior; test invalid and unavailable school states. |
| Sign in / session restore | Partial | Access and refresh tokens now use secure storage; restore validates `/auth/me`; OTP/password-change responses do not create a session; logout attempts server revocation and clears local tokens. Needs Android verification, including refresh rotation and legacy-session migration. |

## School administrator

| Screen | Status | Remaining work |
|---|---|---|
| Command Center | Partial | Validate metric contracts and periods; audit quick actions/alerts for real API writes and truthful confirmation. |
| Live Feed / Radar | Partial | Verify API scope/status semantics and refresh behavior; distinguish live polling from a one-time snapshot. |
| Staff & Tutors | Partial | Timetable now loads staff-specific schedule data; phone action launches the native dialer. Verify onboarding, filters, profile details, timetable API behavior, and leave decisions. |
| Scholars / Learners | Partial | Guardian call/SMS actions launch native intents and report unavailable apps. Verify pagination/detail contracts, enrollment fields, and post-save refresh. |
| Fees & Finance | Partial | Removed the hardcoded term and fake PDF action; invoice export now fetches the protected CSV and offers copy. Verify payment/receipt state and duplicate handling. |
| Broadcast Center | Implemented, verification pending | Resolves parent/staff contacts, supports grade targeting, confirms recipient count before send, calls protected SMS/WhatsApp bulk-send API, and records audience/channel in history. Needs analyzer/device/API verification and provider-result review. |
| Reports | Implemented, verification pending | Server-backed staff-attendance report with a selectable date range, per-staff summary, and detailed CSV copy; invoice register CSV uses the protected export API. Verify permissions, range handling, and output on device. CSV is copied to clipboard rather than saved as a file. |
| Transport Operations | Implemented, verification pending | Operations opens a live transport workspace with summary, student route assignments, routes, vehicles, and fleet/billing/grade reports. The fee roster is limited to administrator roles; teachers see read-only transport details. Admin, Super Admin, and Head Teacher can manage routes and vehicles and assign students. Verify role/app entitlements, endpoints, assignment flow, and reports with a connected school. Driver app remains separate. |
| Approvals | Implemented, verification pending | Operations now opens personal requests for non-admin roles and a review queue with stats/approve/reject for administrators. Verify approval ownership, server permissions, and payloads against live workflows. |
| Boarding | Implemented, verification pending | Operations shows the boarding dashboard, dormitories, exeats, and admin and head-teacher exeat decisions. Verify counts, dormitory occupancy shape, role access, and notification side effects on a connected school. |
| Analytics | Partial | Operations exposes school overview, daily/weekly attendance, grade breakdown, at-risk learners, and late patterns. Detailed reports, filters, exports, and broader analytics workflows are not implemented in mobile. Verify nested report rendering, date ranges, permissions, and school scope. |
| Accounting | Not implemented in mobile | Operations exposes a role-appropriate status entry that explicitly says this module is not implemented in mobile. Chart of accounts, journals, expenses, reconciliation, and accounting reports are web-only. |
| Inventory | Not implemented in mobile | Operations exposes a role-appropriate status entry that explicitly says this module is not implemented in mobile. Items, stores, requisitions, stock movements, and assets are web-only. |
| Library | Not implemented in mobile | Operations exposes a role-appropriate status entry that explicitly says this module is not implemented in mobile. Catalog, circulation, members, loans, fines, and reports are web-only. |
| Learning Hub / LMS | Not implemented in mobile | Operations exposes a role-appropriate status entry that explicitly says this module is not implemented in mobile. Lessons, courses, assignments, and learning progress are web-only. |
| Sign out | Partial | Attempts backend logout/revocation, clears secure credentials and in-memory tenant data. Verify revocation and cache clearing on device. |

## Super Admin

| Screen / flow | Status | Remaining work |
|---|---|---|
| Platform dashboard | Partial | Scholar count now loads from `/learners/stats` at startup and refresh, with loading/error/retry states. Verify scope against school switching and distinguish school-scoped from global metrics. |
| School list / switch | Improved, verification pending | Super Admin enters the platform school directory. Target branding is validated before context replacement; destination auth is rechecked, and separate school identity requires a fresh sign-in. School-scoped caches clear only after validation. Verify against multiple real school deployments. |
| Staff and operations | Partial | Confirm each action's platform permission and tenant scope; avoid reusing school-scoped staff screens without context. |
| Impersonation | Improved, verification pending | Target roles choose the matching shell; user-specific inbox data clears on start/stop; the stop endpoint revokes the bearer token used by Flutter. Verify start/exit, audit, expiry, and role restoration on device. |

## Tutor and staff

| Screen | Status | Remaining work |
|---|---|---|
| Assessments | Implemented, verification pending | Teacher home opens assigned classes and subjects, summative assessment creation, roster score entry, and an assessment report with completion, average, range, and individual scores. It is not a report card and has no parent delivery. Verify subject assignment, class scope, score validation, and save/read behavior on a connected school. |
| Workday / Today Hub | Partial | Replace deferred notification action; verify schedule/day mapping and missing-data states. |
| Clock In / Out | Partial | Verify location permission/geofence contract, server-confirmed state, timeouts, and offline recovery. |
| Attendance register | Partial | Verify class/subject scope, dates/timezone, lock rules, duplicate retries, and save/reload behavior. |
| Timetable | Partial | Confirm assigned-subject scope, empty/error states, and current/next lesson calculation. |
| Profile | Partial | Replace hardcoded staff number, TSC number, subjects/classes, and punctuality with API data; review biometric unlock lifecycle. |
| Leave requests | Partial | Complete staff request history/status and validate admin decisions/notes against the API. |
| School notices | Implemented, verification pending | Staff and teacher shells have a read-only notices feed backed by the signed-in user's notification API, with unread/read state, retry, refresh, and settings access. It shows notices delivered to that user; it is not a global broadcast archive. |
| Notifications | Improved, verification pending | Per-school/account in-app and category preferences now filter inbox and bell count; notification and chat lists refresh every minute while signed in. Native/background push is not enabled because this app has no Firebase/mobile push registration. |
| Schemes / assignments | Partial | Verify API ownership and implement useful detail/progress actions; preserve errors rather than converting failures to empty lists. |

## Release gates

- [ ] Release 0.1.5+6 not built. The APK at `build/app/outputs/flutter-apk/app-release.apk` is an older 0.1.4+5 artifact and does not contain these operations screens.
- [ ] Source verification pending. Flutter analysis could not complete in the current environment.
- [ ] Release signing currently uses the Android debug key; configure protected distribution signing before store distribution.
- [ ] Flutter analyze and existing tests pass.
- [ ] Broadcast flows verified for school parents, a grade, and staff; confirm that unauthorized roles cannot load or send; verify SMS and WhatsApp results/history.
- [ ] No hardcoded school/person/term values remain on shipped screens.
- [ ] All app writes show success only after server confirmation and reload correctly.
- [ ] Android release build is repeatable from `apps/admin_app/` with signing material kept out of Git.

