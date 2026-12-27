# Mobile Operations module coverage

Transport, Approvals, Boarding, and Analytics open dedicated mobile screens from the administrator Operations hub. Accounting, Inventory, Library, and Learning Hub are also listed in Operations, but open an explicit not-implemented status screen. Their detailed workflows remain web-only.

## Implemented mobile workflows

- Teacher Assessments: teachers select assigned classes and subjects, create a summative assessment, enter scores for the class roster, and review the assessed count, class average, score range, and individual results. This is an assessment-level report, not a report card, and it does not send results to parents.
- Transport: fleet, route and student summaries, transport fee roster, route utilization and billing reports, create/edit/archive vehicles and routes, and assign learners to routes.
- Approvals: personal request list for non-admin roles; administrative queue, stats, approve and reject actions for administrator roles.
- Boarding: dashboard, dormitory list, exeat list, and administrator and Head Teacher exeat decisions.
- Analytics (partial): school overview, daily and weekly attendance, grade summary, at-risk learners, and late patterns. Detailed report workflows, filters, and exports are not implemented in mobile.

## Visible but not implemented in mobile

- Accounting: chart of accounts, journals, expenses, reconciliation, and reports.
- Inventory: items, stores, requisitions, stock movements, and asset register.
- Library: catalog, circulation, members, loans, fines, and reports.
- Learning Hub: lesson authoring, courses, assignments, and progress.

The screens marked implemented still need connected-school verification for role permissions, module entitlements, API data shapes, and write actions. Android release packaging was not run in this environment.
