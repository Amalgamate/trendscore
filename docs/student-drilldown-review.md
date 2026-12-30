# Focused list navigation review

This is a source-level review of dashboard navigation and relevant page routes. It does not establish the behavior of every screen in a signed-in production session. Dynamic links and role-specific variants need browser verification.

## Implemented

The Students List cards open a plain, paginated table for Active Students, Boys, Girls or Inactive Students. Boys and Girls use active students only. Grade, stream and search carry through from the card. Inactive includes non-active statuses on non-archived records. The table uses server-side filtering so the count and pagination cover the matching population.

## Candidates for the same treatment

| Area | Finding and suggested destination |
| --- | --- |
| Students | Head Teacher “At-Risk” currently opens the general learner list. Add a list using the same risk definition as the card. Curriculum Head “Pending Learners” opens assessment summary. Show the unassessed cohort for the selected series. |
| Finance | Accountant “Overdue” opens the whole fee collection screen. Add an overdue-invoice table using the same due-date and balance rules as the summary. “Collected” should show posted payments for the same period. “Total Expected” needs a period-scoped billing breakdown. |
| Fee balances | `fees-balances` already routes to the focused `FeeBalancesPage` owing bucket. Cleared, overpaid, sponsored and discounted buckets exist there. Point balance cards at the matching bucket and carry the period filters through. The admin fee donut’s “View Fee Dashboard” intentionally opens a dashboard. |
| Attendance | School Admin “Present today” opens the presence dashboard; offer a dated present/absent roster. Teacher attendance shortcuts open the daily attendance workflow and should remain workflow actions. |
| Assessments | Head Teacher “Assessment Rate” opens assessment creation. Provide a completion table for the series. Secondary Admin unassessed sheet can also lead to the matching learners. Keep assessment creation actions separate. |
| Staff / HR | Head Teacher staff summary opens the full teacher directory. Add an active teaching-staff view when that is the metric. Review HR attendance and payroll tiles for equivalent period/status filters. |
| Planning | School Admin schemes and clashes open planning pages. A submitted-schemes or clash list would match the figures more closely. Preserve calendar editing as a separate action. |
| Transport | Review driver, vehicle, route and student counters against their corresponding tables. Reuse existing transport lists with explicit status and route filters where available. |
| Inventory / facilities / library | Review stock, asset, room and loan counters for matching item tables. Confirm definitions for low stock, availability and overdue loans before wiring links. |
| Communications / documents | Inbox and document-center links are workspace actions. For unread or pending counters, open a filtered message or document table. |
| Parent / student portals | Existing shortcuts often open child, fee, attendance or results pages. Carry the selected child and period into focused views where a card represents a specific count. |
| Settings / reports | Settings and report-generation shortcuts can remain workspace actions. Report counts should open the underlying matching rows with the same filters. |

## Recommended rollout

Prioritize fee overdue/collected, attendance rosters and unassessed learners. Define each card’s query once, reuse it for the count and table, and pass the period, grade, stream and selected learner where applicable. Add pagination, empty/error states and a back link. Verify each role and mobile layout with representative local data. Treat the remaining areas as review candidates until their actual card definitions and live behavior are confirmed.


## Follow-up implementation

- Dashboard lists now include overdue invoices, fee totals by grade, dated attendance records, assessment coverage, unassessed learners and students requiring support.
- Planning links show submitted schemes for the active academic year and overlapping calendar events. Staff links show active teaching roles.
- HR cards open active staff, pending leave, current-month payroll or recent pending requests. The attendance register filters by the same status groups used by its cards.
- Transport assignments open a dedicated table. Vehicle, route and student cards continue to open their respective lists.
- Inventory item cards filter low-stock and asset rows. Library report cards open the catalog, circulation with the appropriate status, or members.
- Parent child attendance shortcuts now retain the selected child.
- Fee balance links carry the dashboard academic year where available.

## Verification and remaining scope

The focused preview tests cover overdue invoices, attendance status and unassessed learners. Source parsing was checked for the changed files. Live signed-in verification across roles and datasets remains outstanding.

The existing risk calculation samples up to 1,000 enrollments and returns up to 1,000 signals. Its count and list use the same calculation within that limit. The dashboard refresh can differ from a later list load as records change.

Communication and document workspace shortcuts remain workspace actions. Report and settings actions also remain actions. Dedicated unread or pending lists for every role, period-specific parent fee and results drilldowns still need a verified source-to-card mapping. Inventory value is a monetary aggregate and has no single status population.


## Remaining-work follow-up

- Parent home unread-message cards open the unified inbox in unread mode. The receipt count and inbox share the same unread rule, and the count includes chat unread totals.
- Parent child attendance, balance and term-average cards open the selected child's matching view. Fee invoices can be filtered by academic year and term. Results retain the selected academic year when opening a child's report cards.
- Document Center now offers category filtering and page navigation. Staff document cards already filter by document type.
- The document records have no pending or approval status field. A pending-document list cannot be derived accurately from these records. Introducing a document approval workflow would require a separate product decision.
- Two focused tests cover unread receipt classification and year/term invoice filtering. Full signed-in browser verification remains outstanding.
