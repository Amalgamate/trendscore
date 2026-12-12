-- Repair three columns where schema.prisma and the migrated database disagree.
--
-- These are not cosmetic. Prisma generates its client from schema.prisma and
-- sends SQL using the schema's column names and types. When the database
-- disagrees, queries fail at runtime with P2022 ("column does not exist") while
-- `model.count()` keeps returning a healthy number, because COUNT(*) never
-- touches the column. That is precisely how this survived undetected.
--
-- Found by scripts/ci/check-migration-drift.sh, which now runs in CI.
--
-- Everything here is guarded and idempotent: these migrations run against
-- seventeen school databases that are in three different states.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. exeat_requests: exeat_type -> "exeatType"
--
-- Commit 791f7883 ("pathway recomedations") renamed the field in
-- schema.prisma and shipped no migration. Every database still has the
-- snake_case column, so every exeatRequest query throws P2022. There is no
-- boarding data yet (0 rows fleet-wide), so a straight rename is safe.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name   = 'exeat_requests'
          AND column_name  = 'exeat_type'
    ) AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name   = 'exeat_requests'
          AND column_name  = 'exeatType'
    ) THEN
        ALTER TABLE "exeat_requests" RENAME COLUMN "exeat_type" TO "exeatType";
        RAISE NOTICE 'exeat_requests.exeat_type renamed to "exeatType"';
    ELSE
        RAISE NOTICE 'exeat_requests: nothing to do (already "exeatType" or column absent)';
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. user_notifications.type and system_changelogs.type: TEXT -> enum
--
-- Both were created as TEXT by their original migrations, then schema.prisma
-- was later changed to declare a Prisma enum. Production has already been
-- converted (by an earlier repair run); databases built purely from migrations
-- have not. Converting TEXT to an enum is safe as long as every existing value
-- is a valid label, so we assert that first and only then convert.
--
-- Defaults are dropped and restored around the conversion because Postgres
-- cannot cast a TEXT default to an enum type in place.
-- ─────────────────────────────────────────────────────────────────────────────

-- 2a. user_notifications.type -> NotificationType
DO $$
DECLARE
    current_type TEXT;
    bad_values   TEXT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'user_notifications' AND column_name = 'type'
    ) THEN
        RAISE NOTICE 'user_notifications.type absent - skipping';
        RETURN;
    END IF;

    SELECT udt_name INTO current_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_notifications' AND column_name = 'type';

    IF current_type = 'NotificationType' THEN
        RAISE NOTICE 'user_notifications.type is already NotificationType';
        RETURN;
    END IF;

    -- Refuse rather than truncate. An unexpected value means this database has
    -- data the enum does not describe; failing loudly is better than dropping it.
    SELECT string_agg(DISTINCT "type", ', ') INTO bad_values
    FROM "user_notifications"
    WHERE "type" IS NOT NULL
      AND "type" NOT IN (
        SELECT unnest(enum_range(NULL::"NotificationType"))::text
      );

    IF bad_values IS NOT NULL THEN
        RAISE EXCEPTION
            'user_notifications.type contains values not present in NotificationType: %. Add them to the enum before migrating.',
            bad_values;
    END IF;

    ALTER TABLE "user_notifications" ALTER COLUMN "type" DROP DEFAULT;
    ALTER TABLE "user_notifications"
        ALTER COLUMN "type" TYPE "NotificationType"
        USING ("type"::text::"NotificationType");
    ALTER TABLE "user_notifications" ALTER COLUMN "type" SET DEFAULT 'INFO';
    RAISE NOTICE 'user_notifications.type converted to NotificationType';
END $$;

-- 2b. system_changelogs.type -> ChangelogType
DO $$
DECLARE
    current_type TEXT;
    bad_values   TEXT;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'system_changelogs' AND column_name = 'type'
    ) THEN
        RAISE NOTICE 'system_changelogs.type absent - skipping';
        RETURN;
    END IF;

    SELECT udt_name INTO current_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'system_changelogs' AND column_name = 'type';

    IF current_type = 'ChangelogType' THEN
        RAISE NOTICE 'system_changelogs.type is already ChangelogType';
        RETURN;
    END IF;

    SELECT string_agg(DISTINCT "type", ', ') INTO bad_values
    FROM "system_changelogs"
    WHERE "type" IS NOT NULL
      AND "type" NOT IN (
        SELECT unnest(enum_range(NULL::"ChangelogType"))::text
      );

    IF bad_values IS NOT NULL THEN
        RAISE EXCEPTION
            'system_changelogs.type contains values not present in ChangelogType: %. Add them to the enum before migrating.',
            bad_values;
    END IF;

    ALTER TABLE "system_changelogs" ALTER COLUMN "type" DROP DEFAULT;
    ALTER TABLE "system_changelogs"
        ALTER COLUMN "type" TYPE "ChangelogType"
        USING ("type"::text::"ChangelogType");
    ALTER TABLE "system_changelogs" ALTER COLUMN "type" SET DEFAULT 'FEATURE';
    RAISE NOTICE 'system_changelogs.type converted to ChangelogType';
END $$;
