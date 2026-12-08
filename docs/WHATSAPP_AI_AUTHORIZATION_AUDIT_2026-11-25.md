# TrendSCORE WhatsApp Assistant & AI Enrichment — Authorization Audit

**Date:** 2026-11-25
**Scope:** Inspection only. No files edited, no migrations, no commits, no deploys, no live data touched.
**Audited tree:** `.worktrees/ai-memory` (branch `feat/ai-memory-and-tools`, commit `3277eb5d`, based on `origin/main` = `1eb57cb6`) — chosen because it is clean and represents the newest AI work. Findings in `server/src/routes/` and `server/src/controllers/` are identical on `origin/main` unless noted.

---

## 1. Working-tree status and enrichment overlap

### 1.1 What actually exists

| Location | State | Contains |
|---|---|---|
| `origin/main` (`1eb57cb6`) | Canonical | Ollama provider (PR #228–#230), Baileys WhatsApp (PR #225), parent WhatsApp assistant (PR #224, #226, #227), head-teacher WhatsApp access (PR #233) |
| `.worktrees/ai-memory` | Clean, 1 commit ahead | **PR #234** — conversation memory + role-scoped school data tools (8 files, +888/−13) |
| Main tree (`feat/audit-fixes`) | 12 local commits, 58 **behind** `origin/main`, 24 modified files | Uncommitted `ai-bridge.service.ts` / `ai-settings.service.ts` changes |

### 1.2 Overlap risk — resolved, nothing to duplicate

- The main tree's uncommitted `ai-bridge.service.ts` and `ai-settings.service.ts` are **byte-identical to `origin/main`** (`git diff --quiet origin/main -- <file>` returns clean). The "modification" is an artifact of the tree being 58 commits behind, not pending work. **Do not re-implement Ollama.**
- PR #234 touches only `server/src/ai/**` and `server/src/controllers/ai.controller.ts`. It does **not** touch `services/ai-bridge.service.ts`, `services/ai-settings.service.ts`, or any WhatsApp service. **No overlap with the WhatsApp assistant.**
- One real conflict to be aware of if both are ever worked together: PR #234 adds `history` to `AIRequest` (`ai/types.ts:140-158`) and loads it in `ai.controller.ts:135-153`. Any future change to `ai.controller.ts:chat` must preserve that block.

### 1.3 Implemented vs. idea

**Implemented and wired:**
- 13 registered AI tools (verified at runtime — see §7): 7 pathway, 2 notification, 4 school-data.
- Deterministic permission layer (`checkToolPermission`), confirmation workflow (single-use, user-bound, 5-min TTL), audit logging to `AuditLog`.
- `FreeWorkflowEngine` — deterministic, no-model path with its own scoping.
- Parent WhatsApp assistant — intent-limited to FEES / RESULTS, link-gated.
- PR #234: conversation memory, `learnerScope`, `schoolData.tools`.

**Partially implemented:**
- `AIPermissionLayer` — header advertises 4 rules; only **1** is enforced (§4, Critical 3).
- `assertSchoolOwnership` — written, exported, **never called** (dead code).
- `get_audit_trail` — implemented but reachable only if `notification.tools` is imported; it is, via `ai/index.ts:7`.

**Ideas / not started:** proactive insights; creative drafting beyond the persona line; any driver-aware transport tool.

---

## 2. Findings, ranked

### CRITICAL

---

**C1. `/api/transport` has no role guard on any route — learners' fees can be billed by any authenticated user**

- `server/src/routes/transport.routes.ts:8` — `router.use(authenticate)` and **nothing else**. No `requireRole`, no `requirePermission`, on any of 18 routes.
- Mounted at `server/src/routes/index.ts:156` behind `requireApp('transport')`, which is a **module-entitlement** check only (`server/src/middleware/requireApp.ts:7-32`) — it does not distinguish PARENT from ADMIN.
- Controllers confirm no self-guarding: `controllers/transport.controller.ts:92` (`createVehicle`), `:190` (`createRoute`), `:889` (`billSingleLearner`), `:1025` (`bulkBillLearners`) validate payloads only.

**Impact:** any authenticated parent or student can create vehicles and routes, reassign learners to routes, and **generate transport fee invoices** for arbitrary learners. This is a financial-integrity issue, not just data exposure.

**Fix:** add `requirePermission('MANAGE_TRANSPORT_TRIPS')` to vehicle/route/assignment writes and to `fee-roster/*` billing; `requireAnyPermission(['MANAGE_TRANSPORT_TRIPS','VIEW_TRANSPORT_TRIPS'])` to reads; `requirePermission('VIEW_ALL_LEARNERS')` to `fee-roster` GET. Route ordering already correct (`/assignments/learner/:learnerId` before `/:routeId`).

---

**C2. Driver→trip object-level authorization does not exist**

- `server/src/domains/transport/trip.controller.ts:163-166` — `getManifest` reads `req.params.tripId` and returns the full manifest with **no caller check**.
- `:79-94` `updateTripStatus`, `:103-126` `recordBoarding`, `:133-157` `recordBulkBoarding` — same, no check.
- `server/src/domains/transport/trip.service.ts:113-123` (`getTripById`), `:129-146` (`updateTripStatus`), `:276-340` (`getTripManifest`) — no caller parameter at all, so the service cannot enforce it.
- `driverUserId` is stored (`trip.service.ts:31, :87`; `trip.controller.ts:30, :46`) and **never read back for authorization** — `grep -rn "driverUserId"` returns only those 4 lines.
- `TransportTrip` carries `schoolId` (`prisma/schema.prisma`), but no query filters on it.
- Route-level: `routes/trips.routes.ts:44-47, 54-58, 64-68, 74-78` grant `DRIVER` via `RECORD_BOARDING_EVENTS` (`config/permissions.ts:121`).

**Impact:** a DRIVER can enumerate any `tripId` and read the manifest of **any** trip — every passenger's name, admission number, grade, stream, **and `primaryContactPhone`/`guardianPhone`** (`trip.service.ts:291, :316`). They can also mark any trip COMPLETED/CANCELLED and record boarding on trips they are not driving.

**Fix:** add `assertDriverOwnsTrip(tripId, context)` resolving `transportTrip.driverUserId === context.user.id`, allowing `TRIP_ADMIN_ROLES` (`trip.controller.ts:19`) to bypass. Call it at the top of all 5 handlers. Reduce manifest payload for DRIVER to `name`, `admissionNumber`, `pickupPoint`, `dropoffPoint`, `boardingStatus` — drop phone numbers, grade, stream. Add `schoolId` to every `transportTrip` `where`.

---

**C3. `AIPermissionLayer` advertises tenant isolation, parent-child and student-self rules; enforces only role membership**

- `server/src/ai/permissions/AIPermissionLayer.ts:1-12` — header states 4 rules.
- `:53-67` `checkToolPermission` — implements **rule 1 only** (`allowedRoles.includes(role)`). Rules 2, 3, 4 are absent.
- `:73-83` `assertSchoolOwnership` — the rule-2 helper. `grep -rn "assertSchoolOwnership"` returns **only the definition**. Dead code.

**Mitigation (why this is Critical-but-contained):** PR #234 added `ai/permissions/learnerScope.ts`, which enforces parent/teacher/student scoping for the 4 new tools. The 7 pathway tools enforce it separately via `pathway.tools.ts:59-83`. So the *outcome* is mostly covered — but the layering is a lie: a future tool author who trusts the header will ship an unscoped tool, and nothing catches it.

**Fix:** delete the false rules from the header and replace with a one-line contract ("this layer checks role membership only; scope is the tool's responsibility — use `learnerScope`"). Then make `assertSchoolOwnership` either used or removed. Cheapest durable option: add a `scope` field to `ToolDefinition` (`'school' | 'class' | 'self'`) and have `executeTool` dispatch to the right assert, failing closed when unset.

---

**C4. Three learner-scoped AI endpoints have no access check at all (IDOR)**

- `server/src/routes/ai.routes.ts:21` `GET /ai/feedback/:learnerId` → `controllers/ai.controller.ts:24-52` → `services/ai-assistant.service.ts:126`
- `server/src/routes/ai.routes.ts:22` `GET /ai/analyze-risk/:learnerId` → `controllers/ai.controller.ts:57-74` → `ai-assistant.service.ts:167`
- `server/src/routes/ai.routes.ts:25` `GET /ai/trend/:learnerId` → `controllers/ai.controller.ts:237-252` → `performanceService.getLearnerPerformanceTrend`

All three take `req.params.learnerId` and pass it straight through. None calls `parentAccessService.canAccessLearner`, `ResourceAccessControl.canAccessLearner()`, or checks class assignment. Grep for role/ownership terms in `ai-assistant.service.ts` returns nothing relevant.

**Impact:** any authenticated user — parent, student, or a DRIVER/COOK account — can read any learner's academic feedback, risk analysis, and performance trend by guessing an id.

**Fix:** add `ResourceAccessControl.canAccessLearner()` to all three routes. Note `canAccessLearner` reads `req.params.id` **or** `req.params.learnerId` (`middleware/permissions.middleware.ts:226, :257`) so it works unchanged.

---

**C5. Assessment and attendance GETs leak any learner's results**

- `routes/assessmentRoutes.ts:166-171` `GET /formative/learner/:learnerId` → `controllers/assessmentController.ts:680-713`. Only `authenticate`. Controller builds `{ learnerId, archived: false }` and queries. **No check.**
- `routes/assessmentRoutes.ts:303-308` `GET /summative/results/learner/:learnerId` → `controllers/assessmentController.ts:1852+`. Same pattern, **no check**.
- `routes/assessmentRoutes.ts:158-163` `GET /formative/bulk`, `:296-301` `GET /summative/results/bulk`, `:208-220` `GET /tests`, `:222-227` `GET /tests/:id` — `authenticate` only.
- `routes/attendance.routes.ts:107-113` `GET /attendance/learner/:learnerId` — `authenticate` only, **but** the controller self-guards PARENT, STUDENT and TEACHER (`controllers/attendance.controller.ts:507-568`). Correct outcome, wrong layer — and the JSDoc at `attendance.routes.ts:105-106` describes a check the route does not perform.

**Impact:** parents and students can read every learner's marks and attendance. The attendance case additionally lets **non-teaching staff** (DRIVER, NURSE, LIBRARIAN, COOK, SECURITY, CLEANER, GROUNDSKEEPER, IT_SUPPORT) read any learner's attendance — they fall through the three `if` branches at `attendance.controller.ts:513, :519, :546` with no else-guard.

**Fix:** add `ResourceAccessControl.canAccessLearner()` to both assessment learner-scoped routes; add `requirePermission('VIEW_ALL_LEARNERS')` to the bulk/test GETs. In `attendance.controller.ts`, convert the three `if` blocks into an explicit allow-list that ends with `throw new ApiError(403, ...)` for any unhandled role. Move the check into the route so JSDoc and code agree.

---

**C6. `FreeWorkflowEngine` parent scoping bypasses family-permission gates**

- `server/src/ai/workflow/FreeWorkflowEngine.ts:109-133` `getScopedLearners`. PARENT branch at `:111-122` queries `familyLinks.some.familyAccount.members.some.userId` — matching **membership only**.
- It omits every gate that `services/parent-access.service.ts:47-52` enforces: `familyMember.status === 'ACTIVE'`, `canLogin !== false`, `canViewReports !== false`, `familyAccount.status === 'ACTIVE'`, `familyAccount.archived === false`, and the learner-archived filter at `:39`.
- Used by `financeWorkflow` (`:138`), `attendanceWorkflow` (`:157`), `assessmentWorkflow` (`:197`), `learnerWorkflow` (`:183`).

**Impact:** a family member who has been **suspended**, or explicitly had `canViewReports` revoked, still gets fee balances, attendance and assessment averages for every learner in that family through the assistant. This directly contradicts the guarantee printed to parents at `services/parent-whatsapp-assistant.service.ts:35` ("Your child's details are only ever shown for learners linked to your own parent account"). It also re-opens, in the AI path only, the archived-learner hole that PR #227 closed for the API.

**Fix:** replace the inline query with `parentAccessService.getAccessibleLearnerIds(context.user.id)` — one line, uses the already-tested implementation. Guard it against an empty result (already handled at `:142`, `:158`, `:198`).

---

### HIGH

---

**H1. `VIEW_OWN_LEARNERS` / `VIEW_OWN_CHILDREN` are dead permissions; teachers get the full directory with PII**

- `config/permissions.ts:62-63` define both, with comments "Teachers see only assigned classes" / "Parents see only their children".
- `grep -rn "VIEW_OWN_LEARNERS\|VIEW_OWN_CHILDREN"` outside `config/permissions.ts` returns **zero hits**. Neither is enforced anywhere.
- `routes/learner.routes.ts:46-50` `GET /learners` uses `requirePermission('VIEW_ALL_LEARNERS')`. Controller `controllers/learner.controller.ts:111-113` scopes only `PARENT`.
- The `select` at `:136-150` returns `dateOfBirth`, `gender`, `parentId`, `primaryContactPhone`, `primaryContactName`, `primaryContactEmail`, `guardianPhone`, `guardianName`, and the parent's `email`/`phone`.
- `VIEW_ALL_LEARNERS` (`config/permissions.ts:61`) includes `DRIVER`, `COOK`, `CLEANER`, `GROUNDSKEEPER`, `IT_SUPPORT`, `SECURITY`, `LIBRARIAN`, `NURSE`.

**Impact:** every teacher — and every non-teaching staff account — can page through the entire learner body with guardian contact details. The comment in `middleware/permissions.middleware.ts:218-224` ("Teachers may browse the school learner directory") confirms this is intentional for *browsing*, but the directory payload is far richer than browsing requires.

**Fix:** two changes. (a) In `getAllLearners`, when `currentUserRole === 'TEACHER'`, restrict to enrolled learners in the teacher's classes, mirroring `attendance.controller.ts:546-568`. (b) Split the projection: keep `VIEW_ALL_LEARNERS` returning identity fields (name, admission, grade, stream) and gate contact/PII fields behind a new `VIEW_LEARNER_CONTACTS` permission. Then either implement `VIEW_OWN_*` or delete them so the permission map stops lying.

---

**H2. Deputies are denied all pathway AI tools while the HTTP layer allows them**

- `ai/permissions/AIPermissionLayer.ts:98-106` `PATHWAY_READ_ROLES`, `:111-116` `PATHWAY_WRITE_ROLES`, `:121-126` `PATHWAY_FINALIZE_ROLES`, `:88-93` `ADMIN_ROLES` — **none include `DEPUTY_HEAD_TEACHER`**.
- HTTP layer grants it by inheritance: `config/permissions.ts:287-289` returns `true` for a deputy whenever `HEAD_TEACHER` is allowed and the permission is not in `DEPUTY_RESTRICTED_PERMISSIONS` (`:18-30`).
- So `VIEW_PATHWAY_CASES` (`:72`), `COUNSEL_PATHWAY` (`:73`), `APPROVE_PATHWAY` (`:74`) are **allowed over HTTP, denied through Wendy**.
- `LOCK_PATHWAY` is correctly excluded from both — the deputy restriction at `:22` and AI `PATHWAY_FINALIZE_ROLES` agree. That part is right.

**Impact:** a deputy head teacher asking Wendy about pathway cases is told they lack access, while the same page works in the UI. Trust-eroding, and it makes the role look broken.

**Fix:** add `DEPUTY_HEAD_TEACHER` to `PATHWAY_READ_ROLES` / `PATHWAY_WRITE_ROLES` / `ADMIN_ROLES`, keep it out of `PATHWAY_FINALIZE_ROLES`. Better: export a single `roleAllows(role, permission)` from `config/permissions.ts` and have the AI layer call it, so the two can never drift again.

---

**H3. `assertLearnerAccess` in pathway tools grants every staff role unrestricted learner access and ignores class scope**

- `ai/tools/pathway.tools.ts:59-60` — `if (PATHWAY_STAFF_ROLES.has(context.user.role)) return;`
- `PATHWAY_STAFF_ROLES` (`:36-42`) includes `TEACHER`.
- No class-assignment check for teachers, unlike `learnerScope.assertLearnerReadAccess`.
- This is the gap PR #234's `learnerScope.ts` was written to close — but only the 4 new tools use it; the 7 pathway tools still use the old helper.

**Impact:** a teacher can pull pathway readiness/status for any learner in the school. Pathway data includes SENIOR pathway recommendations and parent preferences — sensitive. Inconsistent with `learnerScope.ts` which correctly restricts teachers.

**Fix:** replace `assertLearnerAccess` body with `await assertLearnerReadAccess(learnerId, context)` from `ai/permissions/learnerScope.ts`, keeping the PARENT and STUDENT branches folded in (learnerScope already models SCHOOL_WIDE / CLASS_SCOPED plus a deny default). Also add `requirePermission`-equivalent gating to `get_class_pathway_summary` (`:173-185`), which has no class-ownership check either.

---

**H4. `/learners/admission/:admissionNumber` bypasses the learner access control applied to `/learners/:id`**

- `routes/learner.routes.ts:58-62` — `requirePermission('VIEW_ALL_LEARNERS')` only.
- `routes/learner.routes.ts:64-68` — `GET /:id` correctly uses `ResourceAccessControl.canAccessLearner()`.
- `controllers/learner.controller.ts:260-269` returns the learner **with the parent's `email` and `phone` included** (`:264`).

**Impact:** a parent, whose `/learners/:id` lookups are correctly blocked, can fetch the same record via admission number.

**Fix:** add `ResourceAccessControl.canAccessLearner()` to the admission-number route, or delete it in favour of `/:id` if the admission-number lookup is only a UI convenience.

---

**H5. `DEPUTY_HEAD_TEACHER`, `CLEANER`, `GROUNDSKEEPER`, `IT_SUPPORT` omitted from AI tool role lists**

- `ai/tools/notification.tools.ts:16-20` `ALL_ROLES` — 14 of 18 DB roles. Missing the 4 above.
- Consequence: a deputy cannot use `get_notification_summary` although they pass every relevance test for it.

**Fix:** change `ALL_ROLES` to `Object.keys(ROLE_AUTHORITY) as UserRole[]` from `AIPermissionLayer`, or import the canonical list, so this can never under-cover again.

---

### MEDIUM

---

**M1. `submit_pathway_recommendation` and `submit_parent_preference` write without confirmation**

- `ai/tools/pathway.tools.ts:192-236` and `:238-274` — `category: 'SAFE_WRITE'`, `requiresConfirmation: false`.
- The confirmation gate in `executeTool` (`ai/tools/ToolRegistry.ts:105`) only fires on `requiresConfirmation`.

**Impact:** bounded — both are reversible and audited. But the assurance question ("do modifying actions require confirmation?") is **no** for these two, and the `SAFE_WRITE` category is the only thing separating them from silent writes.

**Fix:** decide explicitly. I'd keep them unconfirmed (low harm, high friction cost) but document the rationale in the file header and add an idempotency guard: reject a second identical submission for the same learner within N minutes.

---

**M2. `get_audit_trail` returns raw `oldValue`/`newValue` for any entity type**

- `ai/tools/notification.tools.ts:186-247`. Filters are caller-supplied and unbounded; `select` returns `oldValue`, `newValue`, `changedBy`, and the actor's name and role (`:207-221`).
- Restricted to `AUDIT_ROLES` = SUPER_ADMIN/ADMIN/HEAD_TEACHER (`:22-25`), so blast radius is leadership.

**Impact:** change history contains before/after values for fee edits, learner PII and user records. A HEAD_TEACHER can pull a user's changed field values through the assistant that they might not see in the UI. Note `VIEW_AUDIT_LOGS` is in `DEPUTY_RESTRICTED_PERMISSIONS` (`config/permissions.ts:28`) — but there is no equivalent restriction here.

**Fix:** add an entity-type allow-list, redact `oldValue`/`newValue` for `User` and finance entities, and cap `limit` server-side (currently `Math.min(50, ...)` — adequate).

---

**M3. `req.school` is a process-global cache, not per-user**

- `middleware/schoolContext.middleware.ts:17-19` caches one `school` for 5 minutes; `:37-40` selects `findFirst({ active, archived:false })`.
- `ai.controller.ts:129` then passes `req.school?.id` into `buildAIContext`.

**Assessment:** **not currently exploitable** — one database per school (`server/prisma/schema.prisma`, `deploy/docker-compose.stack.yml:46` sets `DATABASE_URL` per instance), and `User` has no `schoolId` column. `assertSchoolOwnership`'s premise (comparing `context.user.schoolId` to an entity's school) is therefore structurally vacuous, which is why leaving it uncalled has not yet caused a breach.

**Risk:** it becomes a cross-tenant leak the moment two schools share a database. `ContextManager.buildAIContext` (`ai/context/ContextManager.ts:22-69`) also trusts `opts.role` and `opts.schoolId` from its caller rather than re-deriving them from the authenticated user.

**Fix:** document the single-DB invariant at `schoolContext.middleware.ts` and in `learnerScope.ts` (PR #234 already notes it). If multi-tenancy is ever planned, this is the first thing to change.

---

**M4. Confirmation is single-use but the underlying write is not idempotent**

- `ai/confirmations/ConfirmationWorkflow.ts:63-74` — `redisCacheService.take` consumes the id; `:71` binds it to `context.user.id`. Good.
- But nothing deduplicates the *effect*: two separate confirmation round-trips produce two `finalizePathway` calls.

**Impact:** low today (finalize is state-idempotent). Becomes real for any future money-moving tool.

**Fix:** record the confirmation id on the audit row and reject a repeat of the same `(toolName, input, learnerId)` within a short window.

---

### LOW

- **L1.** `routes/trips.routes.ts:51-53` JSDoc says "admin or driver" for `PATCH /:tripId/status`; the guard is `requireAnyPermission(['MANAGE_TRANSPORT_TRIPS','RECORD_BOARDING_EVENTS'])` — which is right, but the comment implies an ownership check that does not exist (see C2).
- **L2.** `attendance.routes.ts:105-106` JSDoc documents PARENT/STUDENT scoping the route does not perform (outcome is correct via controller — see C5).
- **L3.** `TripController.resolveSchoolId()` (`trip.controller.ts:170-178`) picks `findFirst` of the active school rather than the caller's — same single-DB caveat as M3.
- **L4.** `listTools` (`controllers/ai.controller.ts:217-227`) discloses every tool name and `allowedRoles` to any authenticated user. Harmless, mildly useful to an attacker.
- **L5.** `NotificationTools` role array uses `as unknown as any[]` (`:39, :183`), defeating the type check that would have caught H5.

---

## 3. Per-department capability matrix

| Audience | Implemented today | Gap |
|---|---|---|
| **Public / prospective families** | Nothing in `server/src` on this branch — no school-application routes, no unauthenticated AI endpoint. `/api/ai` is fully behind `authenticate` (`routes/ai.routes.ts:12`). Only public surface is `/auth/csrf` and `/webhooks` (`routes/index.ts:92-95`). | Cannot be assessed here. **Applications feature is not in this checkout** — audit it separately before launch. Question 8 is therefore unanswered rather than failed. |
| **Parents / linked learners** | Parent WhatsApp assistant limited to FEES/RESULTS, gated on an active link (`parent-whatsapp-assistant.service.ts:66-80`) **and** a verified parent account with matching phone (`:95-114`). `parentAccessService` correctly handles direct + family links with all gates (`parent-access.service.ts:47-52`). `/learners/:id` correctly guarded. Parent write path correctly guarded (`learner.controller.ts:1081`). | C6 (workflow engine bypass), C4 (3 AI endpoints), C5 (assessment GETs), H4 (admission-number bypass). |
| **Students** | Self-scope in `parentAccess`-adjacent code, `pathway.tools.ts:67-80`, `attendance.controller.ts:519-543`. | C4, C5 — same endpoints. |
| **Teachers / class-subject** | `checkSubjectOwnership` correctly applied on assessment writes (`assessmentRoutes.ts:191, :267, :287`). `attendance.controller.ts:546-568` class-scopes reads. `learnerScope.ts` (PR #234) correct. | H1 (directory PII), H3 (pathway tools unrestricted), C5. |
| **Head teacher / deputy / curriculum** | Head-teacher WhatsApp controls shipped correctly (PR #233). Deputy inherits permissions at HTTP layer (`config/permissions.ts:287-289`). | H2 (AI denies deputy pathway), H5 (deputy missing from tool lists), M2 (audit trail over-exposure). |
| **Accountant / finance** | `FINANCE_ROLES` correctly narrow (`FreeWorkflowEngine.ts:30`); finance answers come from `prisma.feeInvoice.aggregate` (`:145-153`) — **defined queries, cannot invent totals**. PR #234 `FEE_READ_ROLES` excludes TEACHER/RECEPTIONIST. | **C1** — transport fee billing open to everyone. |
| **Reception / admissions** | `VIEW_ALL_LEARNERS` includes RECEPTIONIST; `canAccessLearner` allows GET (`middleware/permissions.middleware.ts:211-216`). | H1 (PII breadth), C5. |
| **Drivers / transport coordinators** | Boarding → presence event → parent notification pipeline works (`trip.service.ts:185-234`). Learner-must-be-assigned check exists (`:171-181`). | **C2** (no trip ownership), **C1** (no route guard). The two most serious findings in this report. |
| **HR / individual staff** | `staffWorkflow` restricted to `STAFF_ROLES` (`FreeWorkflowEngine.ts:223-233`) and returns headcount only — no individual records. Teachers get a correctly-scoped "you can view your own" message. | No individual staff data path through AI at all. `get_audit_trail` is the only staff-adjacent exposure (M2). |
| **Library** | `libraryWorkflow` (`:214-221`) returns aggregate counts, no patron data. | No per-borrower path — acceptable. |
| **Inventory / stores** | Not present in this branch. | Not assessed. |
| **Nurse / welfare** | No AI tool. `VIEW_ALL_LEARNERS` includes NURSE. | H1. |
| **Security** | No AI tool. `VIEW_ALL_LEARNERS` includes SECURITY. | H1. |
| **Facilities / IT** | `CLEANER`, `GROUNDSKEEPER`, `IT_SUPPORT` hold `VIEW_ALL_LEARNERS` (`config/permissions.ts:61`). | H1 — cleaners can page through guardian phone numbers. |

---

## 4. Direct answers to the eight questions

1. **Parent queries restricted to linked learners?** **Mostly no.** Correct in `parent-whatsapp-assistant.service.ts` and `parent-access.service.ts`; **bypassed** in `FreeWorkflowEngine.ts:117` (C6) and absent from 4 learner-scoped endpoints (C4, C5, H4).
2. **Staff identity and role verified before staff-only answers?** **Yes for role, no for scope.** `req.user.role` comes from the JWT (`ai.controller.ts:119`), and `checkToolPermission` enforces role membership. But role ≠ scope, and the layer that claims to bridge them is dead code (C3).
3. **Every query scoped to the correct school?** **Structurally yes, explicitly no.** One database per school makes it safe; no runtime check exists and `assertSchoolOwnership` is never called (M3). Not exploitable today, fragile if tenancy changes.
4. **Driver limited to assigned trip and minimum passenger details?** **No — neither half.** No object-level check (C2), and the manifest returns phone numbers, grade and stream (`trip.service.ts:316`).
5. **Finance answers from defined queries, cannot invent totals?** **Yes.** `FreeWorkflowEngine.financeWorkflow` uses `prisma.feeInvoice.aggregate` (`:145-149`). PR #234's tools likewise. Model-generated prose cannot introduce a number because the figures come from the aggregate, not the prompt. *Caveat:* under `AIProvider=ollama`, `TrendSCOREAI` narrates tool output in a second pass, so a hallucinated *interpretation* of a correct number is possible — but not a fabricated total.
6. **Role mismatches between DB, AI types, route permissions, comments?** **Yes, four.** H2 (deputy), H5 (four roles missing), H1 (`VIEW_OWN_*` dead), C3 (header claims 4 rules, implements 1). Plus L1/L2 where JSDoc describes checks that do not exist.
7. **Modifying actions require confirmation, are audited, resist duplicates?** **Audited: yes** (`ToolRegistry.ts:196-234`). **Confirmation: only for `CONSEQUENTIAL`** — 2 write tools are unconfirmed (M1). **Duplicate-resistance: single-use confirmation, but no effect-level idempotency** (M4).
8. **Public gets approved info without exposing records?** **Cannot be answered from this branch.** No public application surface exists here. Must be audited against the branch that ships school applications.

---

## 5. Existing tests vs. missing tests

**Existing, relevant (all passing on this branch — 56 AI tests across 6 suites):**

| Test | Covers |
|---|---|
| `aiLearnerScope.spec.ts` (22) | `assertLearnerReadAccess` allow/deny for all 18 roles, class-scope union, blank/404/archived — **PR #234, new** |
| `aiConversationMemory.spec.ts` (8) | History threading, truncation, turn cap, confirmation bypass, per-module tools — **PR #234, new** |
| `aiInfrastructure.spec.ts` | Tool-call parsing, confirmation reuse rejection, pathway role policy |
| `aiConversationStore.spec.ts` | History scoped by user + school |
| `parentAccess.service.spec.ts` (7) | Direct + family links, archived-learner exclusion, unrelated rejection |
| `parentAccess.guard.spec.ts`, `parentDashboardAccess.spec.ts` | Parent route guards |
| `parentWhatsAppLink.service.spec.ts`, `whatsapp.logout.spec.ts` | Link lifecycle, auth-volume quirks |
| `pathwayAccess.middleware.spec.ts`, `pathwayRecommendationController.spec.ts` | `LOCK_PATHWAY` enforcement |
| `chunk4.guardConsistency.spec.ts` | Middleware contracts — but its "Route file guard structure" block (`:345-376`) only asserts files **compile**, not that they are guarded |
| `trip.service.test.ts` (16) | Trip business rules — **zero authorization tests**, consistent with C2 |

**Missing — each maps to a finding above:**

1. `transport.routes` guard test: assert `/api/transport` rejects PARENT and STUDENT on every write (C1).
2. `assertDriverOwnsTrip` tests: driver A cannot read manifest / update status / board for driver B's trip; admin can (C2).
3. Manifest projection test: DRIVER payload contains no `phone`, `grade`, `stream` (C2).
4. `FreeWorkflowEngine.getScopedLearners` test: suspended family member and `canViewReports: false` member receive **zero** learners (C6).
5. Route-guard matrix test for `ai.routes.ts`, `assessmentRoutes.ts`, `attendance.routes.ts`, `learner.routes.ts`: for each learner-scoped route, assert a PARENT gets 403 for a non-linked learner (C4, C5, H4).
6. `attendance.controller.getLearnerAttendanceSummary` test with `role: 'DRIVER'` → expect 403 (C5 fall-through).
7. Permission-drift test: for every `Permission` key, `AI` role sets must be a subset of the HTTP role set — would have caught H2 automatically (H2, H5).
8. `ToolDefinition` coverage test: every registered tool's `allowedRoles` is non-empty and drawn from the DB enum (H5, L5).
9. Guard-inventory test replacing `chunk4.guardConsistency.spec.ts:345-376`: parse each route file and assert every non-GET handler has a `requirePermission`/`requireRole`/`ResourceAccessControl` reference — would have caught C1 at review time.

---

## 6. Recommended fix order

Sequenced by exploitability × blast radius, and grouped so each step is independently shippable.

**Wave 1 — stop the bleeding (financial + PII, no schema change)**
1. **C1** — guards on `transport.routes.ts`. Smallest diff, largest exposure.
2. **C2** — `assertDriverOwnsTrip` + manifest projection trim.
3. **C4** — `ResourceAccessControl.canAccessLearner()` on the 3 `ai.routes` endpoints.
4. **C5** — same on 2 assessment routes; add `VIEW_ALL_LEARNERS` to the bulk/test GETs; make the attendance role check fail closed.
5. **C6** — one-line swap to `parentAccessService.getAccessibleLearnerIds` in `FreeWorkflowEngine`.

**Wave 2 — make the layers stop lying**
6. **C3** — correct the `AIPermissionLayer` header; add `scope` to `ToolDefinition` and enforce it in `executeTool`, or delete `assertSchoolOwnership`.
7. **H2 + H5** — single `roleAllows()` source of truth; add `DEPUTY_HEAD_TEACHER` to pathway read/write sets; derive `ALL_ROLES` from `ROLE_AUTHORITY`.
8. **H3** — point `pathway.tools.assertLearnerAccess` at `learnerScope`; add class-ownership to `get_class_pathway_summary`.
9. **H4** — guard the admission-number route.

**Wave 3 — reduce standing exposure**
10. **H1** — teacher-scoped `getAllLearners`; split PII behind a new permission; implement or delete `VIEW_OWN_*`.
11. **M2** — audit-trail entity allow-list + value redaction.
12. **M1 / M4** — document the unconfirmed writes; add effect-level idempotency.

**Wave 4 — durability**
13. Tests 1–9 from §5, in the order listed. Tests 7 and 9 are the highest leverage: they make the whole class of finding regress-proof.
14. **M3** — document the single-DB invariant in `schoolContext.middleware.ts`, `ContextManager.ts` and `learnerScope.ts`.

**Do not block on:** M3 (structural, not exploitable), L1–L5.

---

## 7. Verification performed

- Branch/worktree/diff inspected with `git status`, `git diff --stat`, `git log origin/main..HEAD`, `git worktree list`.
- Confirmed main-tree AI diff is byte-identical to `origin/main` via `git diff --quiet origin/main -- <file>`.
- Loaded the real AI module (`ts-node` + `listTools()`) and confirmed **13 tools register, process does not crash** — dispelling a suspected double-registration error from the dual imports in `ai/index.ts:6-7` and `TrendSCOREAI.ts:32-33` (module caching makes it a no-op).
- Enumerated DB `UserRole` (18) vs `notification ALL_ROLES` (14) vs `VIEW_ALL_LEARNERS` (14) programmatically to produce the exact missing-role lists.
- Traced every learner-scoped route to its controller to distinguish route-level from controller-level enforcement.
- `grep -rn "driverUserId"` and `grep -rn "assertSchoolOwnership"` each returned only definition/write sites — the basis for C2 and C3.

**No files were modified. No migrations run. No commits, pushes or deploys. No live school data read or changed.**
