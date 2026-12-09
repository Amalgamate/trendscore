-- Restores the archive indexes that exist on production but were never in
-- schema.prisma, plus the planner list index.
--
-- These were added straight to the production database at some point and never
-- written back into the model. That makes them invisible: a `migrate reset` or a
-- fresh install silently loses them, and nothing in the repo explains why the
-- admin user list is fast on one database and slow on another. They are now
-- declared in schema.prisma with explicit names, so this migration is what
-- brings any database that lacks them up to date.
--
-- All are plain CREATE INDEX IF NOT EXISTS. No constraint, no data change.

-- users: admin lists filter on archived alone or on archived + status.
CREATE INDEX IF NOT EXISTS "users_archived_idx" ON "users"("archived");
CREATE INDEX IF NOT EXISTS "users_role_archived_status_idx" ON "users"("role", "archived", "status");
CREATE INDEX IF NOT EXISTS "users_status_archived_idx" ON "users"("status", "archived");

-- learners: rosters exclude archived rows first.
CREATE INDEX IF NOT EXISTS "learners_archived_idx" ON "learners"("archived");

-- fee_invoices: the dashboard counts unarchived unpaid invoices.
CREATE INDEX IF NOT EXISTS "fee_invoices_archived_status_idx" ON "fee_invoices"("archived", "status");

-- formative_assessments: count({ status: 'DRAFT', archived: false }).
CREATE INDEX IF NOT EXISTS "formative_assessments_status_archived_idx"
    ON "formative_assessments"("status", "archived");
CREATE INDEX IF NOT EXISTS "formative_assessments_archived_idx"
    ON "formative_assessments"("archived");

-- summative_results: groupBy({ testId }) with archived:false.
CREATE INDEX IF NOT EXISTS "summative_results_archived_testId_idx"
    ON "summative_results"("archived", "testId");

-- schemes_of_work: the planner list page filters academic year + term + status.
-- The old five-column unique key was replaced by schemes_of_work_identity_key
-- (which adds classKey); this plain index keeps the list query covered.
CREATE INDEX IF NOT EXISTS "schemes_of_work_academicYear_term_status_idx"
    ON "schemes_of_work"("academicYear", "term", "status");
