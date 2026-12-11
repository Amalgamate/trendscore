# Trends CORE — Planner Module Discovery & Architecture Audit

**Date:** 9 December 2026
**Scope:** Year Planner, Calendar, Term Setup, All Events, Duty Roster, Timetable
**Branch inspected:** `feat/planner-hardening-v2`
**Nature:** Investigation only. No code, schema, API or data was modified.

**Evidence rule used throughout:** a section is only marked *Implemented* if a real
component renders real data from a real endpoint backed by a real table. A nav link,
a button, or a component name is not evidence on its own. Anything I could not
prove from source is marked **Cannot be verified**.

---

## Executive summary

The Planner is **not one module**. It is **four unrelated subsystems wearing one
menu**, plus one subsystem that is only half inside the menu:

| Subsystem | Storage | Enters the menu via |
|---|---|---|
| Planner events | `events` (Prisma `Event`) | Year Planner, All Events, Calendar |
| Term settings | `term_configs` (Prisma `TermConfig`) | Term Setup |
| Duty rosters | `duty_rosters` + `duty_roster_assignments` | Duty Roster |
| Timetable | `class_schedules` (+ `timetable_*` engine tables) | Timetable |
| Schemes of Work | `schemes_of_work*` | *Not in the Planner menu* — only under Tutors |

The good news: the *hardest* integration already exists and is correct.
`academicYear.service.ts` writes `TermConfig` and the four typed planner events
(`TERM_OPENING`, `TERM_CLOSING`, `MIDTERM_BREAK`, `EXAM_WEEK`) in a **single
transaction**, and `loadAcademicYear()` falls back to planner events when a term has
no config yet. That is a genuine single source of truth for "when are the terms".

The bad news is everything around it:

1. **Nothing except Term Countdown and the Timetable overlay reacts to change.**
   `broadcastKeyDatesChanged()` is emitted by the planner, but the only frontend
   subscriber in the whole app is `TermCountdownCard.jsx`.
2. **The Calendar has no academic-year awareness and no edit/delete.** It fetches one
   month with `start`/`end` only. Navigate to a month before 1 January and the
   `TERM_OPENING` event — stored at UTC midnight — falls into the previous month.
3. **Duty Roster is an island.** It writes no `Event`, exposes no endpoint that the
   Calendar or a teacher's personal view consumes, and no screen anywhere shows a
   teacher their own duties.
4. **All Events is not a page.** "All Events" is the Year Planner with `tab: 'events'`.
5. **The print button does not print the planner.** Global `@media print` CSS hides
   `body *` and re-shows only `#summative-report-content`, `#single-print-content`,
   `.report-card`, `.pdf-report-root` — none of which the planner has.

**Verdict:** the data model is 80% right; the *plumbing between screens* is roughly
20% done. This is a wiring and consistency problem, not a rebuild.

---

# Report 1 — Existing module inventory

### 1.1 What the six navigation items actually are

| Nav item (label) | Nav id / path | What actually renders | Status |
|---|---|---|---|
| **Year Planner** | `annual-planner` (`tab: 'dashboard'`) | `AnnualPlannerPage` → `activeTab === 'dashboard'` | **Implemented** (derived, read-mostly) |
| **Calendar** | `planner-calendar` | `PlannerLayout` → `CalendarView` | **Partially implemented** |
| **Term Setup** | `annual-planner` (`tab: 'terms'`) | `AnnualPlannerPage` → `AcademicYearSetup` | **Implemented** (the strongest section) |
| **All Events** | `annual-planner` (`tab: 'events'`) | `AnnualPlannerPage` → `activeTab === 'events'` (12 month cards) | **Partially implemented** — not a page, no list/agenda, no status field |
| **Duty Roster** | `planner-duty-roster` | `DutyRosterPage` | **Partially implemented** — CRUD only, no calendar/teacher surface |
| **Timetable** | `planner-timetable` | `PlannerLayout` → `TimetablePage` | **Implemented** (separate product-grade subsystem) |

### 1.2 Also inside the Planner menu but not on the brief's list

- `learners-promotion` — "Promotion" sits **inside the Planner section**
  (`useNavigation.js:192`, `permission: 'PROMOTE_LEARNER'`, `app: 'planner'`). It is an
  academic-year *consequence* feature, not a planning feature. It is the only other
  consumer of `TermConfig` for progression.
- `planner-schemes` — **removed from the Planner nav** and only reachable under
  Tutors (`useNavigation.js:211`). Its `PAGE_APP_REQUIREMENTS` entry is
  `'planner-schemes': 'curriculum'`, i.e. it is gated by a different app than the
  section it sits in. This is a latent 403 for tutors without the curriculum app.

### 1.3 Duplicate entry points to the same screens

`AnnualPlannerPage` is reachable at `annual-planner` **and** via `tutors-*` items that
pass `params: { from: 'tutors' }`. `CalendarView` is reachable as `planner-calendar`
**and** as `events-calendar` (for non-parents), which is what the Secondary Admin
dashboard links to. `events-calendar` also routes to `ParentEventsPage` for
`user.role === 'PARENT'`.

> **Note on `user.role === 'PARENT'`** (`PageRouter.jsx:516`): this is a single-role
> check, while the rest of the codebase uses `hasAnyRole` / `usePermissions`. A parent
> who also holds a staff role would be routed to the admin calendar. Low blast radius,
> but it is the same class of bug as the role-normalisation issues already fixed
> elsewhere.

### 1.4 Files that constitute the module

**Frontend**
```
src/components/CBCGrading/pages/planner/AnnualPlannerPage.jsx   898  (Year Planner + All Events)
src/components/CBCGrading/pages/planner/AcademicYearSetup.jsx   501  (Term Setup)
src/components/CBCGrading/pages/planner/CalendarView.jsx        781  (Calendar)
src/components/CBCGrading/pages/planner/DutyRosterPage.jsx      293  (Duty Roster)
src/components/CBCGrading/pages/planner/EventAudiencePicker.jsx 263  (shared by all event forms)
src/components/CBCGrading/pages/planner/PlannerLayout.jsx        29  (shell; also hosts Schemes + Timetable)
src/components/CBCGrading/pages/planner/calendarExternalLinks.js 115  (Google/ICS export)
src/components/CBCGrading/pages/TimetablePage.jsx              1355  (Timetable)
src/components/CBCGrading/pages/timetable/*.jsx                 ~6100 (engine setup, draft editor, change requests, walkthrough)
src/components/CBCGrading/pages/parent/ParentEventsPage.jsx      (parent read-only events)
src/components/CBCGrading/dashboard/TermCountdownCard.jsx        (only live consumer of key dates)
src/services/api/planner.api.js                                  20
src/services/api/timetable.api.js                                40 endpoints
```

**Backend**
```
server/src/routes/planner.routes.ts                  138
server/src/controllers/planner.controller.ts         303
server/src/routes/config.routes.ts                   term + academic-year routes
server/src/controllers/config.controller.ts          term config CRUD
server/src/services/config.service.ts                term config persistence
server/src/services/academicYear.service.ts         477  (the year-setup brain)
server/src/services/termEvents.service.ts            89  (single-term sync)
server/src/services/keyDates.service.ts              (countdown card + socket broadcast)
server/src/services/eventVisibility.service.ts      173  (audience/visibility)
server/src/routes/dutyRoster.routes.ts               72
server/src/controllers/dutyRoster.controller.ts      56
server/src/services/dutyRoster.service.ts           336  (incl. reminder crons)
server/src/modules/timetable/*                       2665 (service, controller, generator, conflicts, change requests)
server/src/controllers/dashboard.controller.ts       getPlannerSummary + upcoming events
server/src/cron-worker.ts                            duty reminders
```

---

# Report 2 — Existing user workflows (and where they break)

### 2.1 Year setup (works, but only because two screens write the same thing)

```
Admin → Planner → Term Setup (tab=terms)
  → AcademicYearSetup loads GET /config/academic-year/:year   (source: 'settings' | 'planner' | 'none')
  → edits three terms + midterm + exam windows
  → POST /config/academic-year {dryRun:true}   → live validation + warnings
  → POST /config/academic-year {dryRun:false}  → ONE transaction:
        upsert TermConfig ×3
        ChangeHistory rows for changed dates (with optional reason)
        delete legacy events ("Term 1 Opens", "Term 1 Midterm Break", …)
        upsert TERM_OPENING / TERM_CLOSING / MIDTERM_BREAK / EXAM_WEEK
        flip isActive to exactly one term
  → redisCacheService.clear() + promotion-readiness notification to admins
```
**Breaks at:** the response returns, `broadcastKeyDatesChanged()` is **not** called by
`saveAcademicYear` (only `upsertTermConfig`/`updateTermConfig` and the planner
controller call it). Even if it were, only `TermCountdownCard` listens. So an admin who
saves the year and then opens Calendar, All Events or Timetable sees stale data until a
manual refresh — and the Calendar has its own refresh button precisely because of this.

### 2.2 Second year-setup path (a real second writer)

`POST /api/config/term` and `PUT /api/config/term/:id` also exist and are wired to
`api.config.upsertTermConfig` / `updateTermConfig`. They:
- validate with `assertValidTermRange` (overlap only, **no** `isClosed` guard),
- call `syncTermEvents` (opening + closing only — **no midterm, no exam week**),
- call `broadcastKeyDatesChanged()`.

So a term edited through the generic settings endpoint silently **loses its mid-term
break and exam week from the planner** (they are not touched, so they survive — but if
a user "fixes" the dates here, the break/exam events keep the old dates and now sit
outside the term). Two writers, two rule sets. This is the single most dangerous
duplication in the module.

### 2.3 Create an event in All Events

```
Admin → All Events (tab=events) → "Add Event Custom"
  → modal: title, description, start/end (datetime-local), category, scope term,
           location, video URL, audience picker
  → POST /planner/events
  → Zod schema → requireRole(SUPER_ADMIN, ADMIN, HEAD_TEACHER, TEACHER)
  → resolveAudienceFields → assertClassIdsExist → prisma.event.create
  → broadcastKeyDatesChanged()   ← emitted, but only the countdown card listens
  → fetchEvents() refetches for the *current* academicYear state only
```
**Breaks at:** no conflict check server-side (conflicts are computed client-side and
only *displayed* on the dashboard tab); no notification to the audience; the event's
`academicYear` comes from the form but `term` is a free choice, so an event can be
filed under Term 2 with a January date and nothing complains.

### 2.4 Create an event from the Calendar

```
Calendar → click a slot → create modal → POST /planner/events
```
**Breaks at:** the payload has **no `academicYear` and no `term`** (see
`buildCreatePayload`, CalendarView.jsx:307-322). Every event created from the Calendar
lands with `academicYear = null`, `term = null`. It therefore **never appears in the
Year Planner** (which queries `?academicYear=`), **never appears in the All Events month
cards** (which filter `d.getFullYear() === academicYear`), and lands in the `OTHER`
bucket of `/events/annual-summary`. It only shows in the Calendar and in parent events
(`ParentEventsPage` also queries by `academicYear`, so parents *don't* see it either).
This is the most severe functional defect found.

### 2.5 Duty roster

```
Admin/Teacher → Duty Roster → create roster (title, DAILY|WEEKLY, start/end,
  reminder toggle, assignments: teacher + date + role + notes)
  → POST /duty-rosters → createRoster (transaction) → roster + assignments
  → cron-worker: previous-day reminder, same-day reminder, weekly summary
```
**Breaks at:** the assignment is invisible to everyone except this one screen. It is not
in the Calendar, not in the Year Planner, not in any teacher dashboard, and the
notification `link: '/app/planner'` drops the teacher on the Year Planner — where duties
are not shown. Weekly summaries ignore `frequency` (a DAILY roster still gets a weekly
summary) and have no `rosterId` in their dedupe key, so two rosters for the same teacher
in the same week suppress each other's summary.

### 2.6 Timetable

```
Admin → Timetable → Engine Setup (bell schedules, rooms, allocations, availability)
  → create plan → version → generate → resolve conflicts → approve → PUBLISH
  → publish transaction: delete class_schedules for those classes/term/year,
     createMany from version entries, archive previous version,
     audit snapshot of replaced overrides, notify teachers + parents
  → TimetablePage reads GET /timetable/effective-schedule?weekStartDate=
     which ALSO overlays planner events for that Mon–Fri (exam week, midterm, holidays)
```
**Breaks at:** publishing rewrites `class_schedules` **destructively** and archives the
previous version, but nothing tells the Calendar or Year Planner that lesson times
changed — which is arguably correct (lessons are not events) but the *overlay* is
one-directional: the Timetable reads planner events, the planner never reads the
Timetable. There is also a **second, legacy writer** to `class_schedules`:
`POST/PUT/DELETE /api/classes/:id/schedules` (used by the quick-edit modal in
`TimetablePage`) writes rows with `isOverride` tracking, bypassing the version/conflict
engine.

---

# Report 3 — Data architecture

### 3.1 Models (Prisma)

**Planner events — `events`**
```
Event
  id, title, description, startDate, endDate, location, meetingLink
  allDay, type (EventType), isParentVisible (derived)
  academicYear Int?          ← plain int, no FK
  term Term?                 ← enum TERM_1|TERM_2|TERM_3
  audience String[]          ← STAFF|TEACHERS|PARENTS|STUDENTS|DRIVERS; empty = all
  classIds String[]          ← targeting for parents/students only
  creatorId → User (Cascade)
  googleEventId String?      ← written by nothing in this repo
  indexes: [startDate], [academicYear, term]
```
Notably **absent**: status (published/cancelled), organiser vs responsible staff,
attachments, recurrence rule, parent-event link, venue FK, `deletedAt`.

**Term settings — `term_configs`**
```
TermConfig
  academicYear Int, term Term, startDate, endDate
  formativeWeight, summativeWeight, isActive, isClosed, archived, archivedBy
  createdBy → User
  @@unique([academicYear, term])
```
`isClosed` is **read but never written** anywhere in the codebase
(`academicYear.service.ts:195` guards on it; no endpoint sets it to `true`). It is dead
state.

**Duty — `duty_rosters`, `duty_roster_assignments`, `duty_notification_logs`**
```
DutyRoster(id, title, frequency DAILY|WEEKLY, startDate, endDate?, isActive,
           reminderEnabled, createdById)
DutyRosterAssignment(id, rosterId, teacherId, dutyDate, role?, notes?)
  @@unique([rosterId, teacherId, dutyDate])
DutyNotificationLog(assignmentId, type PREVIOUS_DAY|SAME_DAY|WEEKLY_SUMMARY)
  @@unique([assignmentId, type])
```
**No FK to `TermConfig`, no FK to `Event`, no term or academicYear column.**

**Timetable — engine + live**
```
BellSchedule → BellPeriod
TimetablePlan(academicYear, term, status) → TimetableVersion(status, publishedAt)
  → TimetableEntry(classId, learningAreaId, teacherId, roomId, bellPeriodId,
                   day, startTime, endTime, lessonType, locked)
TimetableRoom, TeacherAvailability, RoomAvailability, InstructionalAllocation
TimetableChangeRequest(status, requestedBy, reviewedBy, reason)
ClassSchedule  ← the LIVE published timetable every screen reads
  (classId, subject, day, startTime, endTime, room, teacherId, semester, academicYear,
   learningAreaId, isOverride, overrideNote, overriddenAt/By)
```
`ClassSchedule.semester` is a **String**, while `TimetablePlan.term` is the `Term`
enum. They are compared as strings in the publish path (`semester: version.plan.term`).
`ClassSchedule.subject` is a **denormalised string** copied from
`learningArea.name` at publish time — rename a learning area and the live timetable keeps
the old text.

**Schemes of Work (adjacent, in a different menu)**
```
SchemeOfWork(teacherId, grade, learningArea, term, academicYear, classKey, status)
SchemeOfWorkWeek(weekNumber, dates, curriculumSubStrandId, taughtAt)
SchemeOfWorkApproval (audit trail)
```

### 3.2 The actual source of truth, per question

| Question | Source of truth | Secondary copies |
|---|---|---|
| When does Term N start/end? | `term_configs` | `events` rows `TERM_OPENING`/`TERM_CLOSING` (mirrored in the same transaction) |
| Mid-term break / exam week | `events` only (`MIDTERM_BREAK`, `EXAM_WEEK`) | none — **not in TermConfig** |
| Which term is current? | `term_configs.isActive` | fallback inference by month in `getActiveTermConfig` |
| What is on the school calendar? | `events` | — |
| What lessons does a class have? | `class_schedules` (published) | `TimetableEntry` (draft versions) |
| Who is on duty? | `duty_roster_assignments` | — (no copy anywhere) |
| What is a teacher teaching this week? | `class_schedules` | `TimetableEntry` |

**The `midterm`/`exam` asymmetry is the core architectural flaw.** Term dates live in
`term_configs`; the break and exam windows that *describe the same term* live only in
`events`. `syncTermEvents()` (the generic term endpoint) knows nothing about them.
So there are two writers for "term shape" with different coverage, and one of them
silently produces an inconsistent year.

### 3.3 API inventory

**Planner (`/api/planner`, gated by `requireApp('planner')`)**
| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/events` | any authed | `start,end,type,academicYear,term,isParentVisible`; **visibility-filtered** |
| GET | `/events/annual-summary` | any authed | **No frontend caller** |
| POST | `/events` | SUPER_ADMIN, ADMIN, HEAD_TEACHER, TEACHER | |
| POST | `/events/bulk-annual` | SUPER_ADMIN, ADMIN, HEAD_TEACHER | **No frontend caller** |
| PUT | `/events/:id` | SUPER_ADMIN, ADMIN, HEAD_TEACHER, TEACHER | no ownership check |
| DELETE | `/events/:id` | SUPER_ADMIN, ADMIN, HEAD_TEACHER | hard delete, no audit of content |

**Term config (`/api/config`, *not* gated by `requireApp('planner')`)**
| Method | Path | Roles |
|---|---|---|
| GET | `/term` | ADMIN, SUPER_ADMIN, HEAD_TEACHER, HEAD_OF_CURRICULUM, TEACHER |
| GET | `/term/active` | + ACCOUNTANT, PARENT |
| GET | `/term/:term/:year` | ADMIN, SUPER_ADMIN |
| POST | `/term` | ADMIN, SUPER_ADMIN |
| PUT | `/term/:id` | ADMIN, SUPER_ADMIN |
| GET | `/academic-year/:year` | ADMIN, SUPER_ADMIN, HEAD_TEACHER |
| POST | `/academic-year` | ADMIN, SUPER_ADMIN |

**Duty (`/api/duty-rosters`, `requireApp('planner')`)**
GET `/`, GET `/teachers`, POST `/`, PUT `/:id`, DELETE `/:id`.
No "my duties" endpoint. No calendar endpoint.

**Timetable (`/api/timetable`, `requireApp('timetable')`)** — 40 endpoints, all behind
`ACCESS_TIMETABLE` (read) or `EDIT_TIMETABLE` (write). Relevant to the planner:
`GET /calendar-milestones` (**no frontend caller** — the UI uses `effective-schedule`
instead), `GET /effective-schedule`.

**Classes (legacy schedule writer)** — `GET/POST/PUT/DELETE /api/classes/:id/schedules`.

### 3.4 Background jobs

`cron-worker.ts` runs duty reminders (previous day, same day, weekly). No job exists
for: term-boundary transitions (no `isClosed` writer), event reminders, or timetable
propagation.

### 3.5 The integration that *does* work

`getEffectiveWeeklySchedule()` (`timetable.service.ts:965`) fetches `Event` rows
intersecting Mon–Fri and returns `dayMilestones`, `isExamWeek`, `hasMidterm`.
`TimetablePage` renders those as banners and per-day chips. **This is the only
cross-subsystem read in the module, and it is correct** — because it queries `events`
directly rather than joining through a planner API.

---

# Report 4 — Cross-module consistency matrix

`✓` works · `~` partial / with caveats · `✗` does not · `?` cannot be verified

| From ↓ writes → | Year Planner | Calendar | Term Setup | All Events | Duty Roster | Timetable |
|---|---|---|---|---|---|---|
| **Year Planner** | — | `✓` reads `events` by year | `~` dashboard shows dates read from `events`, not `TermConfig` | `✓` same `events` query | `✗` | `~` via `effective-schedule` overlay |
| **Calendar** | `✗` events created here have `academicYear=null` | — | `✗` | `✗` (same reason) | `✗` | `✗` |
| **Term Setup** | `✓` same transaction | `~` events exist but Calendar is month-windowed and year-blind | — | `✓` | `✗` | `✓` via overlay |
| **All Events** | `✓` | `~` only when the event's month is the displayed month | `~` (only for typed term events) | — | `✗` | `✓` via overlay |
| **Duty Roster** | `✗` | `✗` | `✗` | `✗` | — | `✗` |
| **Timetable** | `✗` | `✗` | `✗` | `✗` (lessons are not events — by design) | `✗` | — |

**Live updates:** only `TermCountdownCard` subscribes to `keydates:changed`. Every other
screen is pull-only.

**Read this matrix as the finding:** the module is a **hub-and-spoke around `events`**
with three spokes missing (Calendar→hub write integrity, Duty→hub, Timetable→hub) and
one spoke mis-wired (Year Planner dashboard reads events, not terms).

---

# Report 5 — Functional gaps

### 5.1 Missing functionality

- **Event status.** No published / draft / cancelled. Cancellation is a hard delete.
- **Recurrence.** No RRULE, no "repeat weekly". Duty has `frequency` but does not
  materialise occurrences — it stores one assignment per date and lets the user add each
  one by hand.
- **All Events as a list/agenda.** Only 12 month cards, and they filter by
  `new Date(event.startDate).getFullYear() === academicYear`, so an academic year that
  starts in September shows Jan–Aug events of the *following* calendar year in the wrong
  bucket (or not at all).
- **Duty in any personal view.** No "My duties" screen, no teacher dashboard widget, no
  duty chip in the Calendar.
- **Class and teacher timetable views inside the Planner.** `TimetablePage` shows one
  class at a time; a teacher's own timetable is reachable only through the Classes API.
- **Room/venue as a first-class entity for events.** `Event.location` is free text.
- **Event attachments, organiser vs responsible staff.**
- **Conflict detection at write time.** Client-side only, display-only.
- **Working print.** See 5.5.
- **`isClosed`.** Nothing ever closes a term.

### 5.2 Broken functionality

1. **Calendar-created events are orphaned** (`academicYear`/`term` never sent). Severity:
   critical. Affects Year Planner, All Events, Parent Events.
2. **The Calendar is academic-year-blind.** It queries `start`/`end` of the displayed
   month. On any month containing a 1st, `TERM_OPENING` at `00:00Z` becomes
   `03:00` local (Nairobi) — fine — but for timezones west of UTC it lands on the last
   day of the previous month. `AnnualPlannerPage` has an explicit comment about exactly
   this class of bug for `datetime-local`; the Calendar never got the same treatment.
3. **Print button prints a blank page.** `src/index.css:400` sets `body * {
   visibility: hidden }` and re-shows only report containers. `AnnualPlannerPage` has no
   `#single-print-content` / `.report-card` wrapper. `window.print()` therefore yields
   an empty sheet.
4. **Calendar cannot edit or delete.** `CalendarView` imports neither `updateEvent` nor
   `deleteEvent`; the detail dialog is read-only + export.
5. **`/planner/events` is called without a date range on the Annual Planner**
   (`getEvents({ academicYear })`) — fine — but `ParentEventsPage` and the dashboard
   also call it year-wide, so a school with 10 years of events loads them all.
6. **Legacy term endpoint erases break/exam coherence** (see 2.2).
7. **Duty weekly summary dedupe is per-assignment, not per-roster** → two rosters for one
   teacher in one week silently cancel one summary.
8. **`saveAcademicYear` never emits `keydates:changed`** (the other two writers do).

### 5.3 Duplicated functionality

| Duplication | Detail |
|---|---|
| Two term writers | `/config/academic-year` (full) vs `/config/term` (partial) |
| Two timetable writers | `timetable` module publish vs `classes/:id/schedules` quick edit |
| Two event "list" screens | All Events month cards vs Calendar month view — different filters, different year logic |
| Two calendar routes | `planner-calendar` and `events-calendar` render the same component |
| Three audience UIs | `EventAudiencePicker` reused correctly, but Calendar and Annual Planner each own a separate `emptyForm` shape and payload builder |
| `countWeekdays` / `dateKey` helpers | reimplemented in `AnnualPlannerPage` and `calendarExternalLinks` |

### 5.4 Inconsistent functionality

- **Event type colour mapping differs**: `AnnualPlannerPage` has 18 types with tokens;
  `CalendarView.eventStyleGetter` handles 3 (HOLIDAY, MEETING, meetingLink) and defaults
  everything else to blue.
- **Date handling differs**: Annual Planner round-trips through `datetime-local` in local
  time (documented); `CalendarView` converts to `Date` objects and `.toISOString()`;
  `AcademicYearSetup` uses `YYYY-MM-DD` keys stored at UTC midnight. Three conventions.
- **Year selection**: Annual Planner uses `getDynamicAcademicYears`; Calendar has none;
  Duty has none; Timetable infers `mondayDate.getFullYear()`.
- **Term enum vs string**: `Event.term` is an enum; `ClassSchedule.semester` is a string;
  `DutyRoster` has neither.
- **Audience semantics**: `Event.isParentVisible` is documented as derived, yet
  `AnnualPlannerPage` writes it back from the form and the update controller recomputes
  it — two paths to the same derived column.

### 5.5 UX problems

- "All Events" is a *tab*, not a page — the nav promises a page.
- The Year Planner dashboard's **Terms table reads from `termForms`, which is populated
  from `events`**, not from `TermConfig`. If a term has a config but no `TERM_OPENING`
  event (possible via the legacy endpoint), the dashboard shows "Dates not set" while
  Term Setup shows dates.
- Calendar's "Create Event" and All Events' "Add Event Custom" produce different
  records. A user cannot tell which form is canonical.
- Duty Roster's list shows *all* rosters to *every* user in the school; there is no
  "my duties" filter.
- No empty-state guidance on Term Setup for a school that has never set a year.
- Conflict warnings are surfaced only on the dashboard tab, not where the conflict is
  created.

---

# Report 6 — Recommended unified architecture

Guiding rule: **`events` is the calendar of record; `term_configs` owns the term;
nothing else should own a date that the calendar needs to show.** Do not introduce a
new "Planning" super-model.

### 6.1 Canonical ownership

| Concern | Owner | Everyone else |
|---|---|---|
| Term start/end, active term | `term_configs` | reads via `/config/academic-year/:year` |
| Break & exam windows | `term_configs` (**promote from `events`**) | planner events become a *projection* |
| School calendar | `events` | Calendar, Year Planner, Parent Events, Timetable overlay all read it |
| Duty | `duty_roster_assignments` | exposed as a *read model* merged into personal calendar views |
| Lessons | `class_schedules` | never becomes `Event` |

**The one schema change that unlocks consistency:** add `midtermStart/End`,
`examStart/End` to `TermConfig` (nullable), and make `events` for
`MIDTERM_BREAK`/`EXAM_WEEK` a projection written by the same transaction that already
writes the other two. Then delete the partial writer (`/config/term` POST/PUT) or make
it delegate to `saveAcademicYear`. This removes the only true duplication of term data
without adding a model.

### 6.2 The missing join: a unified "calendar feed"

Rather than merging tables, introduce **one read endpoint** that composes the four
sources into a single normalised list:

```
GET /api/planner/feed?from=&to=&types=&audience=
  → Event rows (visibility-filtered, unchanged rules)
  → DutyRosterAssignment rows where teacherId = me (kind: 'DUTY')
  → (optional) published ClassSchedule rows where teacherId = me (kind: 'LESSON')
  → returns { id, kind, sourceId, title, start, end, allDay, audience, readOnly }
```
`kind` decides edit affordances: `EVENT` → planner routes; `DUTY` → duty roster; `LESSON`
→ timetable. **Nothing new is stored.** The Calendar, the Year Planner and a teacher's
"Today" view all consume this one endpoint, so consistency is structural rather than
per-screen.

### 6.3 The correct Timetable ↔ Planner relationship

State it explicitly, because the brief asks:

> A lesson is **not** an event. A timetable is a repeating weekly pattern within a term;
> an event is a dated, one-off (or multi-day) occurrence. Turning 40 weekly lessons × 3
> terms into `Event` rows would flood the calendar, break the audience model, and make
> every parent's "Upcoming Events" list unusable.

The correct relationship is **overlay, not copy** — which is what
`getEffectiveWeeklySchedule` already does. Extend it: the Calendar should render a
*quiet* band for "school day, lessons running" derived from `ClassSchedule`, and *hide*
lesson blocks on `HOLIDAY`/`MIDTERM_BREAK` days and *suppress* them during `EXAM_WEEK`.
That is one query (`calendar-milestones` already exists and is unused) plus one
condition in the Calendar renderer.

### 6.4 Write-path rules to enforce centrally

1. Any event created from **any** screen must resolve `academicYear` and `term` from
   `TermConfig` when the client omits them (server-side, in `createEvent`).
2. `Event` writes must reject a date range that falls outside the resolved term unless
   `term = null` (school-wide event).
3. Conflict detection moves into a shared `eventConflict.service` called by
   `createEvent`/`updateEvent`/`bulkCreateAnnualPlan`, returning `409` with the clashing
   events — the client already has the overlap logic; it should not be the only copy.
4. Every planner write emits `keydates:changed`; Calendar, Year Planner, All Events and
   `TermCountdownCard` subscribe.
5. Cancellation: add `Event.status` (`SCHEDULED|CANCELLED`) rather than deleting, so
   history survives and "cancelled" is visible. This is additive and does not break
   existing rows.

### 6.5 Print

Wrap the Year Planner (and a future annual report) in `id="single-print-content"` —
the CSS contract already exists. No new print stylesheet needed.

---

# Report 7 — Proposed user journeys

### 7.1 School administrator — start of year

1. **Planner → Term Setup.** Enter Term 1/2/3 dates, mid-term breaks, exam weeks.
   Preview shows validation + warnings (already built). Save.
2. *Immediately after save:* Calendar, Year Planner dashboard and Term Countdown all
   refresh (socket), because the transaction also wrote the four typed events.
3. **Planner → All Events.** Add the non-term items (sports day, parents' evening,
   visiting speaker). The form pre-selects the term implied by the date; conflicts are
   rejected inline with a link to the clashing event.
4. **Planner → Duty Roster.** Create a Term-1 weekly roster; each assignment shows up
   immediately in the Calendar as a `DUTY` chip on the assigned teacher's day (via the
   feed), and in that teacher's dashboard "Today".
5. **Planner → Timetable.** Publish the term timetable. Teachers get a notification;
   the Calendar now shades exam-week days and hides lesson bands on holidays.
6. **Print / export.** One button produces the annual planner *with* term dates, breaks,
   exam weeks and key events, and can be exported as ICS for Google Calendar.

### 7.2 Teacher — a normal week

1. **Dashboard "Today"** shows: my lessons (from `class_schedules`), my duty (if any),
   and the next three key dates — one card, three sources, one endpoint.
2. **Planner → Calendar (personal view).** Month view shows school events I can see
   (audience-filtered), my duty days, and my lessons. Events I cannot edit are read-only
   with a "request change" affordance instead of a disabled form.
3. **Create an event** (class trip): the form inherits my term, targets my class, and
   the event appears in the admin's Year Planner because the server filled
   `academicYear`/`term`.
4. **Duty.** I see tomorrow's duty in the countdown card and get the existing cron
   reminder; the link now lands on my duty view, not the Year Planner.

---

# Report 8 — Prioritised recommendations

### P0 — Critical (data integrity / correctness)

| # | Issue | Where |
|---|---|---|
| P0-1 | Calendar-created events have `academicYear=null`/`term=null` → invisible in Year Planner, All Events, Parent Events. Resolve server-side in `createEvent`. | `planner.controller.ts:106`, `CalendarView.jsx:307` |
| P0-2 | Two term writers with different rules; `/config/term` can desynchronise break/exam windows. Delegate or remove. | `config.controller.ts:105-144`, `termEvents.service.ts` |
| P0-3 | Break/exam windows live only in `events` while term dates live in `term_configs`. Promote to `TermConfig` so one transaction owns the term. | `academicYear.service.ts:354-398` |
| P0-4 | Print produces a blank page. Wrap in `#single-print-content`. | `AnnualPlannerPage.jsx:481`, `index.css:400` |
| P0-5 | No server-side conflict check on event create/update. | `planner.controller.ts` |

### P1 — Essential

| # | Issue |
|---|---|
| P1-1 | Unified `GET /planner/feed` (events + duty + optional lessons) and make Calendar/Year Planner consume it. |
| P1-2 | Calendar: academic-year context, edit + delete, real-time refresh on `keydates:changed`. |
| P1-3 | Duty visible to the teacher: "My duties" + dashboard card + calendar chip. |
| P1-4 | `saveAcademicYear` emits `keydates:changed`; subscribe Calendar + Year Planner. |
| P1-5 | Make "All Events" a real page (list/agenda + year cards), not a tab. |

### P2 — Important

| # | Issue |
|---|---|
| P2-1 | `Event.status` (SCHEDULED/CANCELLED) instead of hard delete; soft-delete + history. |
| P2-2 | Unify event type → colour mapping into one token map used by Calendar, All Events, Year Planner. |
| P2-3 | Unify the two event forms into one `EventFormDialog` (the fields are already identical). |
| P2-4 | Term `isClosed` — implement or delete. |
| P2-5 | Timetable: single writer for `class_schedules` (route quick-edit through the change-request flow). |
| P2-6 | Exam-week / holiday suppression of lesson bands in the Calendar overlay. |
| P2-7 | Fix duty weekly-summary dedupe key and respect `frequency`. |

### P3 — Future

- Recurrence (RRULE) for events, materialised per occurrence.
- Event attachments and organiser/responsible-staff fields.
- Venue as an entity shared with Timetable rooms (so "Lab 2 double-booked" is detectable
  across events and lessons).
- Room/teacher availability checks spanning events *and* lessons.
- Annual planner PDF template (beyond print) and ICS subscription feed per audience.
- Bring Schemes of Work back into the Planner menu (it is currently gated by a different
  app slug than the section it lives in).

---

# Report 9 — Files and implementation impact

> Indicative only. Nothing below has been changed.

**Schema (`server/prisma/schema.prisma`)**
- `TermConfig`: add `midtermStart/midtermEnd/examStart/examEnd` (nullable `DateTime`).
- `Event`: add `status` enum + index; consider `organiserId`, `responsibleStaffId`.
- `DutyRosterAssignment`: consider `term`, `academicYear` (or derive from date).
- Migration: backfill term windows from existing `MIDTERM_BREAK`/`EXAM_WEEK` events.

**Backend**
| File | Change |
|---|---|
| `controllers/planner.controller.ts` | resolve `academicYear`/`term` server-side; conflict check; `status` handling |
| `services/academicYear.service.ts` | write break/exam to `TermConfig`; emit `keydates:changed` |
| `services/termEvents.service.ts` | either expand to full term shape or delete in favour of `saveAcademicYear` |
| `controllers/config.controller.ts` + `services/config.service.ts` | delegate `/config/term` to the year service |
| `services/keyDates.service.ts` | include duty items in the countdown payload |
| **new** `services/plannerFeed.service.ts` | compose events + duty + lessons |
| **new** `routes/plannerFeed` (or add to `planner.routes.ts`) | `GET /planner/feed` |
| `routes/dutyRoster.routes.ts` | `GET /duty-rosters/mine` |
| `services/dutyRoster.service.ts` | dedupe key, frequency-aware summaries, feed projection |
| `modules/timetable/timetable.service.ts` | keep overlay; expose it to the feed |
| `controllers/dashboard.controller.ts` | "Today" = feed slice, not three separate queries |
| `cron-worker.ts` | (optional) term-boundary job if `isClosed` is implemented |

**Frontend**
| File | Change |
|---|---|
| `planner/CalendarView.jsx` | year context, edit/delete, unified feed, type colours, refresh on socket |
| `planner/AnnualPlannerPage.jsx` | print wrapper; Terms table from `TermConfig`; shared form dialog |
| `planner/AcademicYearSetup.jsx` | unchanged if schema keeps its shape (it already sends midterm/exam) |
| `planner/DutyRosterPage.jsx` | "my duties" filter; link into feed |
| **new** `planner/EventFormDialog.jsx` | extract the two duplicate forms |
| **new** `planner/plannerTokens.js` | single EVENT_TYPES map |
| `pages/TimetablePage.jsx` | consume feed for milestones (optional) |
| `services/api/planner.api.js` | `getFeed`, `getMyDuties` |
| `dashboard/TermCountdownCard.jsx` | render duty items |
| `layout/PageRouter.jsx` | `events-calendar` → single `hasAnyRole` check |
| `hooks/useNavigation.js` | fix `planner-schemes` app slug; reconsider `learners-promotion` placement |
| `src/index.css` | no change if `#single-print-content` is used |

**Tests to add/extend**
`planner.controller` (year/term resolution, conflict 409), `academicYear.service`
(break/exam persistence, socket emit), `dutyRoster.service` (dedupe, frequency),
`timetable.service` (overlay unchanged), plus a frontend test that an event created
from `CalendarView` carries `academicYear`.

---

## Open questions for review

1. Should `Event.status` be added (P2-1), or is hard delete acceptable given the audit
   log already records the deletion?
2. Should lessons appear in the *school-wide* calendar at all, or only in a personal
   "My week" view? (Recommendation: personal only; school-wide calendar stays quiet.)
3. Is `/config/term` used anywhere outside the Planner that I should preserve, or can it
   be reduced to a read-only projection of the academic year?
4. Should duty assignments belong to a term (add `term`/`academicYear`) or stay
   date-driven? (Recommendation: date-driven, term derived — it avoids a second source
   of truth.)

---

*Awaiting review before any implementation.*
