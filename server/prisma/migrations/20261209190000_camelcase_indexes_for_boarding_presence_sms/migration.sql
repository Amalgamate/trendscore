-- Rebuilds the boarding / presence / SMS / transport indexes under the names
-- Prisma generates, and drops the ones that no longer match a model index.
--
-- The phase-3 / phase-5 migrations (20260804*) created several of these tables
-- with hand-written snake_case index names, e.g. "dorm_roll_calls_school_date_idx"
-- for @@index([schoolId, date]). Prisma derives an index name from the *model
-- field* names, not the physical columns, so the expected name is
-- "dorm_roll_calls_schoolId_date_idx" and `migrate diff` reports the legacy one
-- as an extra and the model's one as missing. Same index, different identifier -
-- the drift is cosmetic, but it means a future `migrate reset` would silently
-- rename them.
--
-- IMPORTANT: column names here are the *physical* ones. Some models map every
-- field (DormRollCall/ExeatRequest/PresenceEvent -> @map snake_case) while
-- others have no @map at all (ParentSmsReply/PresenceRule/TransportTrip ->
-- camelCase columns). Using the model field name where a @map exists fails with
-- `column "school_id" does not exist` - which is exactly how the first version of
-- this migration died.
--
-- Every step is guarded, so this is a no-op wherever the target index already
-- exists. The affected tables are empty on every database checked (presence_events
-- has 4 rows and no duplicate key), so the unique index cannot fail on data.

-- ── dorm_roll_calls ───────────────────────────────────────────────────────────
-- @@index([schoolId, date]), both @map'd to snake_case.
DROP INDEX IF EXISTS "dorm_roll_calls_school_date_idx";
CREATE INDEX IF NOT EXISTS "dorm_roll_calls_schoolId_date_idx" ON "dorm_roll_calls"("school_id", "date");

-- ── exeat_requests ────────────────────────────────────────────────────────────
-- @@index([learnerId, departureDate]) -> physical learner_id, departure_date.
-- @@index([schoolId, status, returnDate]) had no index at all.
DROP INDEX IF EXISTS "exeat_requests_learner_idx";
CREATE INDEX IF NOT EXISTS "exeat_requests_learnerId_departureDate_idx"
    ON "exeat_requests"("learner_id", "departure_date");
CREATE INDEX IF NOT EXISTS "exeat_requests_schoolId_status_returnDate_idx"
    ON "exeat_requests"("school_id", "status", "return_date");

-- ── parent_sms_replies ────────────────────────────────────────────────────────
-- No @map on this model, so the columns are camelCase.
DROP INDEX IF EXISTS "parent_sms_replies_phone_idx";
DROP INDEX IF EXISTS "parent_sms_replies_school_processed_idx";
CREATE INDEX IF NOT EXISTS "parent_sms_replies_fromPhone_receivedAt_idx"
    ON "parent_sms_replies"("fromPhone", "receivedAt");
CREATE INDEX IF NOT EXISTS "parent_sms_replies_schoolId_processed_idx"
    ON "parent_sms_replies"("schoolId", "processed");

-- ── presence_event_failures ───────────────────────────────────────────────────
DROP INDEX IF EXISTS "presence_event_failures_retry_idx";
CREATE INDEX IF NOT EXISTS "presence_event_failures_resolved_retryCount_idx"
    ON "presence_event_failures"("resolved", "retryCount");

-- ── presence_events ───────────────────────────────────────────────────────────
-- All @map'd: school_id, person_id, event_type, timestamp, source_module, source_record_id.
DROP INDEX IF EXISTS "presence_events_person_ts_idx";
DROP INDEX IF EXISTS "presence_events_school_ts_idx";
DROP INDEX IF EXISTS "presence_events_event_type_ts_idx";
DROP INDEX IF EXISTS "presence_events_school_type_ts_idx";
DROP INDEX IF EXISTS "presence_events_source_idx";
CREATE INDEX IF NOT EXISTS "presence_events_personId_timestamp_idx"
    ON "presence_events"("person_id", "timestamp");
CREATE INDEX IF NOT EXISTS "presence_events_schoolId_timestamp_idx"
    ON "presence_events"("school_id", "timestamp");
CREATE INDEX IF NOT EXISTS "presence_events_eventType_timestamp_idx"
    ON "presence_events"("event_type", "timestamp");
CREATE INDEX IF NOT EXISTS "presence_events_schoolId_eventType_timestamp_idx"
    ON "presence_events"("school_id", "event_type", "timestamp");
CREATE INDEX IF NOT EXISTS "presence_events_sourceModule_sourceRecordId_idx"
    ON "presence_events"("source_module", "source_record_id");
-- @@unique([schoolId, personId, eventType, timestamp])
CREATE UNIQUE INDEX IF NOT EXISTS "presence_events_schoolId_personId_eventType_timestamp_key"
    ON "presence_events"("school_id", "person_id", "event_type", "timestamp");

-- ── presence_rule_violations ──────────────────────────────────────────────────
-- @@index([personId, detectedAt]) and @@index([schoolId, resolvedAt]);
-- personId/detectedAt/resolvedAt are camelCase, school_id is @map'd.
DROP INDEX IF EXISTS "presence_rule_violations_person_idx";
DROP INDEX IF EXISTS "presence_rule_violations_school_idx";
CREATE INDEX IF NOT EXISTS "presence_rule_violations_personId_detectedAt_idx"
    ON "presence_rule_violations"("personId", "detectedAt");
CREATE INDEX IF NOT EXISTS "presence_rule_violations_schoolId_resolvedAt_idx"
    ON "presence_rule_violations"("school_id", "resolvedAt");

-- ── presence_rules ────────────────────────────────────────────────────────────
-- @@unique([schoolId, ruleCode]); the legacy index is already unique, so renaming
-- keeps the constraint without rebuilding.
--
-- ALTER INDEX IF EXISTS only guards the *source* index. If the target name
-- already exists the statement still fails with "relation ... already exists",
-- which is how this migration died on ibse / alrahma / mwangaza-cs. Rename only
-- when the target is absent, and drop the legacy index when it is redundant.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'presence_rules_school_rule_unique' AND relkind = 'i') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'presence_rules_schoolId_ruleCode_key' AND relkind = 'i') THEN
            ALTER INDEX "presence_rules_school_rule_unique" RENAME TO "presence_rules_schoolId_ruleCode_key";
        ELSE
            DROP INDEX "presence_rules_school_rule_unique";
        END IF;
    END IF;
END $$;

-- ── sms_outbound_audits ───────────────────────────────────────────────────────
DROP INDEX IF EXISTS "sms_outbound_audits_school_trigger_created_idx";
DROP INDEX IF EXISTS "sms_outbound_audits_phone_created_idx";
DROP INDEX IF EXISTS "sms_outbound_audits_status_retry_idx";
CREATE INDEX IF NOT EXISTS "sms_outbound_audits_schoolId_triggerType_createdAt_idx"
    ON "sms_outbound_audits"("schoolId", "triggerType", "createdAt");
CREATE INDEX IF NOT EXISTS "sms_outbound_audits_status_retryCount_idx"
    ON "sms_outbound_audits"("status", "retryCount");
CREATE INDEX IF NOT EXISTS "sms_outbound_audits_recipientPhone_createdAt_idx"
    ON "sms_outbound_audits"("recipientPhone", "createdAt");

-- ── transport ─────────────────────────────────────────────────────────────────
DROP INDEX IF EXISTS "transport_boarding_events_trip_idx";
DROP INDEX IF EXISTS "transport_boarding_events_learner_idx";
CREATE INDEX IF NOT EXISTS "transport_boarding_events_tripId_idx"
    ON "transport_boarding_events"("tripId");
CREATE INDEX IF NOT EXISTS "transport_boarding_events_learnerId_recordedAt_idx"
    ON "transport_boarding_events"("learnerId", "recordedAt");

-- @@index([routeId, date]) already exists as transport_trips_route_date_idx;
-- rename instead of rebuilding. @@index([schoolId, date]) has no counterpart.
-- Same guard as above: the target name may already exist.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname = 'transport_trips_route_date_idx' AND relkind = 'i') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname = 'transport_trips_routeId_date_idx' AND relkind = 'i') THEN
            ALTER INDEX "transport_trips_route_date_idx" RENAME TO "transport_trips_routeId_date_idx";
        ELSE
            DROP INDEX "transport_trips_route_date_idx";
        END IF;
    END IF;
END $$;
CREATE INDEX IF NOT EXISTS "transport_trips_schoolId_date_idx"
    ON "transport_trips"("schoolId", "date");

-- ── scheme_of_work_weeks ──────────────────────────────────────────────────────
-- Created by 20261209100000 before the relation was added to the model.
CREATE INDEX IF NOT EXISTS "scheme_of_work_weeks_curriculumSubStrandId_idx"
    ON "scheme_of_work_weeks"("curriculumSubStrandId");

-- ── formative_assessments ─────────────────────────────────────────────────────
-- level_id is a legacy snake_case column that the model still maps; the
-- learner/learning-area index already exists under the model's name.
DROP INDEX IF EXISTS "formative_assessments_learnerId_learningArea_term_academicY_idx";

-- ── indexes with no model counterpart ─────────────────────────────────────────
-- These exist only because a table was reshaped or a field dropped. Dropping
-- them is what makes the database match schema.prisma.
DROP INDEX IF EXISTS "attendances_marked_by_idx";
DROP INDEX IF EXISTS "grading_ranges_parentBand_idx";
DROP INDEX IF EXISTS "learning_lessons_dueDate_idx";
