-- Renames six tables from snake_case to the camelCase columns their models
-- declare.
--
-- The phase-3 and phase-5 migrations (20260804*) created presence_event_failures,
-- presence_rule_violations, presence_rules, sms_outbound_audits,
-- transport_boarding_events and transport_trips in raw snake_case, and
-- 20260804030000 did the same for parent_sms_replies (handled in 20261209185000).
-- Their Prisma models declare camelCase with no @map, so Prisma emits
-- "schoolId", "retryCount", "tripId" - columns that do not exist. Every query
-- against these tables fails at the column level.
--
-- It goes unnoticed on production because production also carries a parallel set
-- of camelCase columns added later by db push; the snake_case ones are dead
-- weight there. A database built purely from migrations has only the snake_case
-- set.
--
-- These six tables are empty on every database checked, so this renames rather
-- than copies. Columns that already exist under the target name are skipped, so
-- it is a no-op on production.
--
-- NOT renamed: presence_rule_violations.school_id. That model keeps
-- `schoolId String @map("school_id")`, so the physical column must stay
-- school_id. Renaming it to schoolId silently breaks every Prisma query on the
-- table - Prisma emits "school_id" and the column no longer exists.

DO $$
DECLARE
    spec  RECORD;
    pair  TEXT[];
    tbl   TEXT;
    pairs TEXT[][];
BEGIN
    FOR spec IN
        SELECT * FROM (VALUES
            ('presence_event_failures', ARRAY[
                ['school_id','schoolId'], ['source_module','sourceModule'],
                ['source_record_id','sourceRecordId'], ['attempted_at','attemptedAt'],
                ['error_message','errorMessage'], ['retry_count','retryCount'],
                ['created_at','createdAt']]),
            ('presence_rule_violations', ARRAY[
                ['rule_id','ruleId'],
                ['person_id','personId'], ['person_type','personType'],
                ['detected_at','detectedAt'], ['resolved_at','resolvedAt'],
                ['created_at','createdAt']]),
            ('presence_rules', ARRAY[
                ['school_id','schoolId'], ['rule_code','ruleCode'],
                ['created_at','createdAt'], ['updated_at','updatedAt']]),
            ('sms_outbound_audits', ARRAY[
                ['school_id','schoolId'], ['trigger_type','triggerType'],
                ['recipient_phone','recipientPhone'], ['recipient_name','recipientName'],
                ['learner_id','learnerId'], ['user_id','userId'],
                ['template_key','templateKey'], ['message_body','messageBody'],
                ['provider_msg_id','providerMsgId'], ['retry_count','retryCount'],
                ['retry_at','retryAt'], ['failure_reason','failureReason'],
                ['sent_at','sentAt'], ['sent_by_user_id','sentByUserId'],
                ['created_at','createdAt']]),
            ('transport_boarding_events', ARRAY[
                ['trip_id','tripId'], ['learner_id','learnerId'],
                ['event_type','eventType'], ['recorded_at','recordedAt'],
                ['recorded_by','recordedBy'], ['device_id','deviceId'],
                ['created_at','createdAt']]),
            ('transport_trips', ARRAY[
                ['school_id','schoolId'], ['route_id','routeId'],
                ['departed_at','departedAt'], ['arrived_at','arrivedAt'],
                ['driver_user_id','driverUserId'], ['created_at','createdAt'],
                ['updated_at','updatedAt']])
        ) AS t(tbl, pairs)
    LOOP
        FOREACH pair SLICE 1 IN ARRAY spec.pairs LOOP
            IF EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = spec.tbl
                          AND column_name = pair[1])
               AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = spec.tbl
                          AND column_name = pair[2]) THEN
                EXECUTE format('ALTER TABLE %I RENAME COLUMN %I TO %I', spec.tbl, pair[1], pair[2]);
            END IF;
        END LOOP;
    END LOOP;
END $$;
