-- Bring transport_trips / transport_boarding_events / transport_no_shows into
-- line with schema.prisma, which declares snake_case columns via @map.
--
-- WHY THIS EXISTS
-- ---------------
-- Two migrations disagree and the disagreement was never reconciled:
--
--   * 20261209187000_rename_presence_sms_transport_columns renames
--     transport_trips and transport_boarding_events columns FROM snake_case TO
--     camelCase. Its header says "Their Prisma models declare camelCase with no
--     @map" - which was true when it was written.
--   * schema.prisma has since moved both models to @map snake_case
--     (schoolId @map("school_id"), tripId @map("trip_id"), ...). No migration
--     moved the columns back.
--
-- So `prisma migrate deploy` on an empty database produces camelCase columns and
-- Prisma then queries snake_case ones. Pass 3 of scripts/ci/check-migration-drift.sh
-- caught it; main went red on `migrations` at b227078e and has stayed red.
--
-- LIVE DATABASES ARE IN THREE DIFFERENT STATES, measured 2026-12-13:
--
--   camelCase  zawadi-db, ibse, mck, and the other stack tenants
--   snake_case demo (the canary, re-migrated from scratch)
--
-- Only ibse holds rows (18 boarding events, 50 trips). Everything else is empty.
-- A plain RENAME therefore fixes one state and breaks the other, so every step
-- below is guarded on information_schema and is a no-op where already correct.
-- Nothing is dropped: when both spellings exist, values are copied into the
-- snake_case column and the camelCase one is removed only after that.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Columns: camelCase -> snake_case
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    spec  RECORD;
    pair  TEXT[];
    has_legacy BOOLEAN;
    has_mapped BOOLEAN;
BEGIN
    FOR spec IN
        SELECT * FROM (VALUES
            ('transport_trips', ARRAY[
                ['schoolId','school_id'], ['routeId','route_id'],
                ['departedAt','departed_at'], ['arrivedAt','arrived_at'],
                ['driverUserId','driver_user_id'],
                ['createdAt','created_at'], ['updatedAt','updated_at']]),
            ('transport_boarding_events', ARRAY[
                ['tripId','trip_id'], ['learnerId','learner_id'],
                ['eventType','event_type'], ['recordedAt','recorded_at'],
                ['recordedBy','recorded_by'], ['deviceId','device_id'],
                ['createdAt','created_at']]),
            ('transport_no_shows', ARRAY[
                ['tripId','trip_id'], ['learnerId','learner_id'],
                ['reportedBy','reported_by'], ['reportedAt','reported_at'],
                ['guardianNotifiedAt','guardian_notified_at'],
                ['createdAt','created_at']])
        ) AS t(tbl, pairs)
    LOOP
        FOREACH pair SLICE 1 IN ARRAY spec.pairs LOOP
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_schema='public' AND table_name=spec.tbl
                             AND column_name=pair[1]) INTO has_legacy;
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_schema='public' AND table_name=spec.tbl
                             AND column_name=pair[2]) INTO has_mapped;

            IF has_legacy AND NOT has_mapped THEN
                EXECUTE format('ALTER TABLE %I RENAME COLUMN %I TO %I',
                               spec.tbl, pair[1], pair[2]);
                RAISE NOTICE '%: %.% -> %', spec.tbl, spec.tbl, pair[1], pair[2];
            ELSIF has_legacy AND has_mapped THEN
                -- Both present: keep the data, then retire the camelCase column.
                EXECUTE format('UPDATE %I SET %I = COALESCE(%I, %I) WHERE %I IS NULL',
                               spec.tbl, pair[2], pair[2], pair[1], pair[2]);
                EXECUTE format('ALTER TABLE %I DROP COLUMN %I',
                               spec.tbl, pair[1]);
                RAISE NOTICE '%: merged %.% into % and dropped it',
                             spec.tbl, spec.tbl, pair[1], pair[2];
            END IF;
        END LOOP;
    END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Foreign keys
--
-- 20261209160000 created them under hand-written names against the camelCase
-- columns (transport_trips_route_fk, transport_boarding_events_trip_fk).
-- Prisma expects <table>_<column>_fkey against the snake_case columns. Drop the
-- legacy constraint and let a guarded ADD recreate it on the mapped column.
--
-- Guard by definition (the referenced table), never by conname alone: a
-- hand-written guard re-adds an FK that already exists.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
    legacy RECORD;
BEGIN
    FOR legacy IN
        SELECT conrelid::regclass::text AS tbl, conname
        FROM pg_constraint
        WHERE contype = 'f'
          AND conrelid::regclass::text IN
              ('transport_trips','transport_boarding_events','transport_no_shows')
          AND conname IN ('transport_trips_route_fk',
                          'transport_boarding_events_trip_fk',
                          'transport_no_shows_trip_fkey',
                          'transport_no_shows_learner_fkey')
    LOOP
        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', legacy.tbl, legacy.conname);
        RAISE NOTICE 'dropped legacy FK %.%', legacy.tbl, legacy.conname;
    END LOOP;
END $$;

-- Re-add on the snake_case columns only when no FK already covers that column.
DO $$
DECLARE
    spec RECORD;
    col  SMALLINT;
BEGIN
    FOR spec IN
        SELECT * FROM (VALUES
            ('transport_trips',           'route_id', 'transport_routes', 'RESTRICT'),
            ('transport_boarding_events', 'trip_id',  'transport_trips',  'RESTRICT'),
            ('transport_no_shows',        'trip_id',  'transport_trips',  'CASCADE'),
            ('transport_no_shows',        'learner_id','learners',        'CASCADE')
        ) AS t(tbl, column_name, ref_table, on_delete)
    LOOP
        SELECT attnum INTO col
        FROM pg_attribute
        WHERE attrelid = format('public.%I', spec.tbl)::regclass
          AND attname = spec.column_name AND NOT attisdropped;

        IF col IS NULL THEN
            RAISE NOTICE '%: column % absent - skipping FK', spec.tbl, spec.column_name;
            CONTINUE;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conrelid = format('public.%I', spec.tbl)::regclass
              AND contype = 'f'
              AND conkey = ARRAY[col]
              AND confrelid = format('public.%I', spec.ref_table)::regclass
        ) THEN
            EXECUTE format(
                'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(id) ON DELETE %s ON UPDATE CASCADE',
                spec.tbl,
                spec.tbl || '_' || spec.column_name || '_fkey',
                spec.column_name, spec.ref_table, spec.on_delete);
            RAISE NOTICE 'added FK %.%', spec.tbl, spec.column_name;
        END IF;
    END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Indexes
--
-- Rebuild under the names Prisma derives from the *model fields*, on the
-- snake_case columns. The camelCase-named ones from 20261209190000 are dropped
-- first so the table does not carry two identical indexes.
-- ─────────────────────────────────────────────────────────────────────────────
DROP INDEX IF EXISTS "transport_boarding_events_tripId_idx";
DROP INDEX IF EXISTS "transport_boarding_events_learnerId_recordedAt_idx";
DROP INDEX IF EXISTS "transport_trips_routeId_date_idx";
DROP INDEX IF EXISTS "transport_trips_schoolId_date_idx";
DROP INDEX IF EXISTS "transport_trips_route_date_idx";
DROP INDEX IF EXISTS "transport_trips_school_date_idx";

CREATE INDEX IF NOT EXISTS "transport_boarding_events_trip_id_idx"
    ON "transport_boarding_events"("trip_id");
CREATE INDEX IF NOT EXISTS "transport_boarding_events_learner_id_recorded_at_idx"
    ON "transport_boarding_events"("learner_id", "recorded_at");

-- @@unique([routeId, date, direction], map: "transport_trips_route_date_direction_unique")
-- This one is a UNIQUE CONSTRAINT, not a bare index, so it has to be dropped as
-- a constraint: `DROP INDEX` fails with "constraint ... requires it".
ALTER TABLE "transport_trips"
    DROP CONSTRAINT IF EXISTS "transport_trips_route_date_direction_unique";
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'public.transport_trips'::regclass
          AND conname = 'transport_trips_route_date_direction_unique'
    ) THEN
        ALTER TABLE "transport_trips"
            ADD CONSTRAINT "transport_trips_route_date_direction_unique"
            UNIQUE ("route_id", "date", "direction");
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "transport_trips_route_id_date_idx"
    ON "transport_trips"("route_id", "date");
CREATE INDEX IF NOT EXISTS "transport_trips_school_id_date_idx"
    ON "transport_trips"("school_id", "date");
CREATE INDEX IF NOT EXISTS "transport_trips_vehicle_id_date_idx"
    ON "transport_trips"("vehicle_id", "date");

-- transport_no_shows indexes still carry their pre-@map names.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname='transport_no_shows_learner_reported_at_idx' AND relkind='i') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname='transport_no_shows_learner_id_reported_at_idx' AND relkind='i') THEN
            ALTER INDEX "transport_no_shows_learner_reported_at_idx"
                RENAME TO "transport_no_shows_learner_id_reported_at_idx";
        ELSE
            DROP INDEX "transport_no_shows_learner_reported_at_idx";
        END IF;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class WHERE relname='transport_no_shows_trip_learner_unique' AND relkind='i') THEN
        IF NOT EXISTS (SELECT 1 FROM pg_class WHERE relname='transport_no_shows_trip_id_learner_id_key' AND relkind='i') THEN
            ALTER INDEX "transport_no_shows_trip_learner_unique"
                RENAME TO "transport_no_shows_trip_id_learner_id_key";
        ELSE
            DROP INDEX "transport_no_shows_trip_learner_unique";
        END IF;
    END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Residue left by the two conflicting migrations
--
-- Each of these is reported by `migrate diff` and none is cosmetic: a duplicate
-- FK doubles the work on every write, and an extra `id` DEFAULT makes the column
-- diverge from the model (Prisma generates `@default(uuid())` client-side).
-- ─────────────────────────────────────────────────────────────────────────────

-- 4a. transport_trips carried TWO identical vehicle_id foreign keys - one from
-- 20261209160000 (transport_trips_vehicle_fk) and one from the model
-- (transport_trips_vehicle_id_fkey). Keep the model's name.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='public.transport_trips'::regclass
                 AND conname='transport_trips_vehicle_fk')
       AND EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='public.transport_trips'::regclass
                 AND conname='transport_trips_vehicle_id_fkey') THEN
        ALTER TABLE "transport_trips" DROP CONSTRAINT "transport_trips_vehicle_fk";
    ELSIF EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='public.transport_trips'::regclass
                 AND conname='transport_trips_vehicle_fk') THEN
        ALTER TABLE "transport_trips"
            RENAME CONSTRAINT "transport_trips_vehicle_fk" TO "transport_trips_vehicle_id_fkey";
    END IF;
END $$;

-- 4b. transport_no_shows.learner_id is ON DELETE CASCADE in the database but the
-- model declares no onDelete, which Prisma reads as RESTRICT. Recreate it.
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='public.transport_no_shows'::regclass
                 AND conname='transport_no_shows_learner_id_fkey'
                 AND pg_get_constraintdef(oid) ILIKE '%ON DELETE CASCADE%') THEN
        ALTER TABLE "transport_no_shows" DROP CONSTRAINT "transport_no_shows_learner_id_fkey";
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
               WHERE conrelid='public.transport_no_shows'::regclass
                 AND conname='transport_no_shows_learner_id_fkey') THEN
        ALTER TABLE "transport_no_shows"
            ADD CONSTRAINT "transport_no_shows_learner_id_fkey"
            FOREIGN KEY ("learner_id") REFERENCES "learners"("id")
            ON DELETE RESTRICT ON UPDATE CASCADE;
    END IF;
END $$;

-- 4c. The raw-CREATE-TABLE migrations set a database-side gen_random_uuid()
-- default on id. Prisma generates uuid() client-side, so the default must go.
ALTER TABLE "transport_trips"            ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "transport_boarding_events"  ALTER COLUMN "id" DROP DEFAULT;
ALTER TABLE "transport_no_shows"         ALTER COLUMN "id" DROP DEFAULT;

-- 4d. transport_trips.updated_at was created with a DB-side CURRENT_TIMESTAMP
-- default. The model uses @updatedAt, which Prisma sets in the client, so the
-- database default is drift.
ALTER TABLE "transport_trips" ALTER COLUMN "updated_at" DROP DEFAULT;
