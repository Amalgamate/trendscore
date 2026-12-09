-- Renames parent_sms_replies to the camelCase column names the model declares.
--
-- 20260804030000_phase3_parent_sms_replies created the table in raw snake_case
-- (from_phone, message_body, received_at, ...). The Prisma model has no @map on
-- any of them, so Prisma reads and writes "fromPhone", "messageBody",
-- "receivedAt" - which do not exist. Every query against this table fails.
--
-- Production hides it because it also carries a set of camelCase columns added
-- later by db push, so the snake_case ones are dead weight there. A database
-- built purely from migrations only has the snake_case set.
--
-- Both are empty on every database checked, so this renames rather than copies.
-- The guarded DO block keeps it a no-op wherever the camelCase column is already
-- present.

DO $$
DECLARE
    pair TEXT[];
BEGIN
    FOREACH pair SLICE 1 IN ARRAY ARRAY[
        ['school_id',            'schoolId'],
        ['from_phone',           'fromPhone'],
        ['message_body',         'messageBody'],
        ['received_at',          'receivedAt'],
        ['provider_msg_id',      'providerMsgId'],
        ['linked_learner_id',    'linkedLearnerId'],
        ['linked_notification_id','linkedNotificationId'],
        ['processed_at',         'processedAt'],
        ['created_at',           'createdAt']
    ]
    LOOP
        IF EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'parent_sms_replies'
                      AND column_name = pair[1])
           AND NOT EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = 'parent_sms_replies'
                      AND column_name = pair[2]) THEN
            EXECUTE format('ALTER TABLE "parent_sms_replies" RENAME COLUMN %I TO %I', pair[1], pair[2]);
        END IF;
    END LOOP;
END $$;
