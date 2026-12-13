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
--
-- Two things happen here, and they are NOT the same operation:
--
--   * transport_trips keeps schoolId - schema.prisma maps it to school_id.
--   * transport_boarding_events and transport_no_shows DROPPED schoolId when
--     tenancy moved to the request context (Learner has no schoolId either).
--     The column is dead weight: leaving it renamed to school_id would be drift
--     the model does not declare, and 20261209187000 only ever added it.
--
-- So the spec carries a third element per column: 'keep' or 'drop'.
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
                ['schoolId','school_id','keep'], ['routeId','route_id','keep'],
                ['departedAt','departed_at','keep'], ['arrivedAt','arrived_at','keep'],
                ['driverUserId','driver_user_id','keep'],
                ['createdAt','created_at','keep'], ['updatedAt','updated_at','keep']]),
            ('transport_boarding_events', ARRAY[
                ['tripId','trip_id','keep'], ['learnerId','learner_id','keep'],
                ['eventType','event_type','keep'], ['recordedAt','recorded_at','keep'],
                ['recordedBy','recorded_by','keep'], ['deviceId','device_id','keep'],
                ['createdAt','created_at','keep'],
                ['schoolId','school_id','drop']]),
            ('transport_no_shows', ARRAY[
                ['tripId','trip_id','keep'], ['learnerId','learner_id','keep'],
                ['reportedBy','reported_by','keep'], ['reportedAt','reported_at','keep'],
                ['guardianNotifiedAt','guardian_notified_at','keep'],
                ['createdAt','created_at','keep'],
                ['schoolId','school_id','drop']])
        ) AS t(tbl, pairs)
    LOOP
        FOREACH pair SLICE 1 IN ARRAY spec.pairs LOOP
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_schema='public' AND table_name=spec.tbl
                             AND column_name=pair[1]) INTO has_legacy;
            SELECT EXISTS (SELECT 1 FROM information_schema.columns
                           WHERE table_schema='public' AND table_name=spec.tbl
                             AND column_name=pair[2]) INTO has_mapped;

            IF pair[3] = 'drop' THEN
                -- Retired column: remove it under either spelling. The data is
                -- already unreachable from the model, and on every live tenant
                -- measured 2026-12-13 the column is NOT NULL yet never read.
                IF has_mapped THEN
                    EXECUTE format('ALTER TABLE %I DROP COLUMN %I', spec.tbl, pair[2]);
                    RAISE NOTICE '%: dropped retired column %.%', spec.tbl, spec.tbl, pair[2];
                END IF;
                IF has_legacy THEN
                    EXECUTE format('ALTER TABLE %I DROP COLUMN %I', spec.tbl, pair[1]);
                    RAISE NOTICE '%: dropped retired column %.%', spec.tbl, spec.tbl, pair[1];
                END IF;

            ELSIF has_legacy AND NOT has_mapped THEN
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
-- Two vintages of hand-written constraint name exist, and both must go so the
-- model's <table>_<column>_fkey can be rebuilt on the snake_case column:
--
--   20261209160000  transport_trips_route_fk
--                   transport_boarding_events_trip_fk
--                   transport_no_shows_trip_fkey
--                   transport_no_shows_learner_fkey
--   20261209190000  transport_trips_routeId_fkey        <- camelCase in the NAME
--                   transport_boarding_events_tripId_fkey
--
-- The second pair is easy to miss: the constraint NAME says routeId while the
-- column it covers has already been renamed to route_id. ibse carries both
-- generations at once, i.e. two live FKs over the same column.
--
-- Guard by definition (the column), never by conname alone: a hand-written guard
-- re-adds an FK that already exists.
-- ─────────────────────────────────────────────────────────────────────────────

-- Two passes, and the order matters.
--
-- ibse carries BOTH transport_trips_route_fk and transport_trips_routeId_fkey on
-- the same column. Recreating under the model's name while a sibling duplicate is
-- still present collides ("constraint ... already exists"), so every non-standard
-- FK is dropped first, and only then are they rebuilt. The definition of each is
-- captured before the drop so ON DELETE / ON UPDATE survive.
CREATE TEMP TABLE _transport_fk_repair (
    tbl        text,
    src_col    text,
    ref_tbl    text,
    ref_col    text,
    new_name   text,
    ondelete   text,
    onupdate   text
) ON COMMIT DROP;

DO $$
DECLARE
    fk RECORD;
    expected TEXT;
    src_col TEXT;
BEGIN
    FOR fk IN
        SELECT conrelid AS relid, conrelid::regclass::text AS tbl, conname,
               conkey, confrelid, confkey, confupdtype, confdeltype
        FROM pg_constraint
        WHERE contype = 'f'
          AND conrelid::regclass::text IN
              ('transport_trips','transport_boarding_events','transport_no_shows')
    LOOP
        -- Only touch single-column FKs; the transport schema has no composites.
        CONTINUE WHEN array_length(fk.conkey, 1) <> 1;

        src_col := (SELECT attname FROM pg_attribute
                    WHERE attrelid = fk.relid AND attnum = fk.conkey[1]);
        expected := fk.tbl || '_' || src_col || '_fkey';

        CONTINUE WHEN fk.conname = expected;

        -- pg_constraint action codes: a=NO ACTION r=RESTRICT c=CASCADE
        -- n=SET NULL d=SET DEFAULT. The transport FKs only ever use these.
        INSERT INTO _transport_fk_repair VALUES (
            fk.tbl, src_col,
            fk.confrelid::regclass::text,
            (SELECT attname FROM pg_attribute
             WHERE attrelid = fk.confrelid AND attnum = fk.confkey[1]),
            expected,
            CASE fk.confdeltype
                 WHEN 'c' THEN 'CASCADE'
                 WHEN 'n' THEN 'SET NULL'
                 WHEN 'd' THEN 'SET DEFAULT'
                 ELSE 'RESTRICT' END,
            CASE fk.confupdtype
                 WHEN 'c' THEN 'CASCADE'
                 WHEN 'n' THEN 'SET NULL'
                 WHEN 'd' THEN 'SET DEFAULT'
                 WHEN 'r' THEN 'RESTRICT'
                 ELSE 'NO ACTION' END
        );

        EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', fk.tbl, fk.conname);
        RAISE NOTICE 'dropped non-standard FK % on % (expected %)',
                     fk.conname, fk.tbl, expected;
    END LOOP;
END $$;

-- Pass 2: rebuild under the model's name, skipping any that is already correct
-- and any whose column section 1 retired.
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT DISTINCT ON (tbl, src_col) * FROM _transport_fk_repair
        ORDER BY tbl, src_col, new_name
    LOOP
        CONTINUE WHEN to_regclass(r.tbl) IS NULL OR to_regclass(r.ref_tbl) IS NULL;

        IF NOT EXISTS (SELECT 1 FROM pg_attribute
                       WHERE attrelid = to_regclass(r.tbl)
                         AND attname = r.src_col AND NOT attisdropped) THEN
            RAISE NOTICE 'column %.% retired - FK not recreated', r.tbl, r.src_col;
            CONTINUE;
        END IF;

        IF EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid = to_regclass(r.tbl) AND conname = r.new_name) THEN
            RAISE NOTICE 'FK % already present on %', r.new_name, r.tbl;
            CONTINUE;
        END IF;

        EXECUTE format(
            'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(%I) ON DELETE %s ON UPDATE %s',
            r.tbl, r.new_name, r.src_col, r.ref_tbl, r.ref_col, r.ondelete, r.onupdate);
        RAISE NOTICE 're-added FK % on % (ON DELETE % / ON UPDATE %)',
                     r.new_name, r.tbl, r.ondelete, r.onupdate;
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
EXCEPTION
    -- regclass casts are resolved eagerly, so a tenant without the transport
    -- tables at all would abort the block. Nothing to repair in that case.
    WHEN undefined_table THEN
        RAISE NOTICE 'transport tables absent - FK repair skipped';
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Indexes
--
-- Rebuild under the names Prisma derives from the *model fields*, on the
-- snake_case columns. The camelCase-named ones from 20261209190000 are dropped
-- first so the table does not carry two identical indexes.
--
-- Every statement here is inside the guard because a tenant that predates the
-- transport module has none of these tables, and plain CREATE INDEX would abort
-- the whole migration.
-- ─────────────────────────────────────────────────────────────────────────────
DO $outer$
BEGIN
IF to_regclass('public.transport_trips') IS NULL THEN
    RAISE NOTICE 'transport tables absent - index rebuild skipped';
    RETURN;
END IF;

DROP INDEX IF EXISTS "transport_boarding_events_tripId_idx";
DROP INDEX IF EXISTS "transport_boarding_events_learnerId_recordedAt_idx";
DROP INDEX IF EXISTS "transport_trips_routeId_date_idx";
DROP INDEX IF EXISTS "transport_trips_schoolId_date_idx";
DROP INDEX IF EXISTS "transport_trips_route_date_idx";
DROP INDEX IF EXISTS "transport_trips_school_date_idx";

-- Two different migrations created the same (vehicle_id, date) index under two
-- different names - 20261005093000 as transport_trips_vehicle_date_idx and
-- 20261005170000 as transport_trips_vehicle_id_date_idx. The model only declares
-- @@index([vehicleId, date]), so the underscore-free spelling is a duplicate.
-- This shows up on a from-scratch replay too, so it is not tenant-specific.
DROP INDEX IF EXISTS "transport_trips_vehicle_date_idx";

-- Pre-@map unique on (routeId, date, direction), created by 20261209190000 as
-- "transport_trips_routeId_date_direction_key". Because Postgres tracks index
-- column *numbers*, this index survives the rename in section 1 and keeps
-- occupying the exact same key space as transport_trips_route_date_direction_unique
-- - so the ADD CONSTRAINT below dies with 42P07 unless this goes first.
-- (Found on ibse; no other tenant carries it.)
DROP INDEX IF EXISTS "transport_trips_routeId_date_direction_key";

CREATE INDEX IF NOT EXISTS "transport_boarding_events_trip_id_idx"
    ON "transport_boarding_events"("trip_id");
CREATE INDEX IF NOT EXISTS "transport_boarding_events_learner_id_recorded_at_idx"
    ON "transport_boarding_events"("learner_id", "recorded_at");

-- @@unique([routeId, date, direction], map: "transport_trips_route_date_direction_unique")
--
-- Three states exist across the fleet, and all three must be handled:
--   1. a UNIQUE CONSTRAINT with that name        (fresh DB, demo)
--   2. a plain UNIQUE INDEX with that name        (ibse - this is the one that bit)
--   3. the index under the legacy pre-@map name   (20261209160000 path)
-- `DROP INDEX` fails on state 1 ("constraint requires it") and
-- `DROP CONSTRAINT IF EXISTS` silently does nothing on state 2, which then dies
-- with 42P07 "relation already exists" on the ADD. Drop whichever object type is
-- actually present before rebuilding.
--
-- The whole section is skipped when transport_trips is absent, so the migration
-- is also safe on a tenant that predates the transport module.
DO $$
DECLARE
    has_constraint BOOLEAN;
    has_index      BOOLEAN;
BEGIN
    SELECT EXISTS (SELECT 1 FROM pg_constraint
                   WHERE conrelid='public.transport_trips'::regclass
                     AND conname='transport_trips_route_date_direction_unique')
      INTO has_constraint;
    SELECT EXISTS (SELECT 1 FROM pg_class
                   WHERE relname='transport_trips_route_date_direction_unique'
                     AND relkind='i')
      INTO has_index;

    IF has_constraint THEN
        ALTER TABLE "transport_trips"
            DROP CONSTRAINT "transport_trips_route_date_direction_unique";
    ELSIF has_index THEN
        DROP INDEX "transport_trips_route_date_direction_unique";
    END IF;

    ALTER TABLE "transport_trips"
        ADD CONSTRAINT "transport_trips_route_date_direction_unique"
        UNIQUE ("route_id", "date", "direction");
END $$;

-- Every other unique index on the same key columns is now redundant: the
-- constraint above already enforces the same uniqueness. Prisma derives index
-- names from the model field names, so any "routeId..." spelling is a leftover.
-- Drop them by definition, not by a fixed name list, so tenants that never ran
-- 20261209190000 are unaffected and this stays a no-op on a fresh database.
DO $$
DECLARE
    idx RECORD;
BEGIN
    FOR idx IN
        SELECT c.relname
        FROM pg_index i
        JOIN pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = 'public.transport_trips'::regclass
          AND i.indisunique
          AND i.indisvalid
          AND c.relname <> 'transport_trips_pkey'
          AND c.relname <> 'transport_trips_route_date_direction_unique'
          AND (SELECT array_agg(a.attname ORDER BY a.attname)
               FROM unnest(i.indkey) AS k(attnum)
               JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.attnum)
              = ARRAY['date','direction','route_id']::name[]
    LOOP
        EXECUTE format('DROP INDEX %I', idx.relname);
        RAISE NOTICE 'dropped redundant unique index %', idx.relname;
    END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS "transport_trips_route_id_date_idx"
    ON "transport_trips"("route_id", "date");
CREATE INDEX IF NOT EXISTS "transport_trips_school_id_date_idx"
    ON "transport_trips"("school_id", "date");
CREATE INDEX IF NOT EXISTS "transport_trips_vehicle_id_date_idx"
    ON "transport_trips"("vehicle_id", "date");

END $outer$;

-- transport_no_shows indexes still carry their pre-@map names.
DO $$ BEGIN
    IF to_regclass('public.transport_no_shows') IS NULL THEN
        RAISE NOTICE 'transport_no_shows absent - index rename skipped';
        RETURN;
    END IF;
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
-- (transport_trips_vehicle_id_fkey). Section 2 already dropped the odd name out;
-- this is the belt-and-braces case where only the legacy name survived.
DO $$ BEGIN
    IF to_regclass('public.transport_trips') IS NULL THEN
        RAISE NOTICE 'transport_trips absent - vehicle FK cleanup skipped';
        RETURN;
    END IF;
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
    IF to_regclass('public.transport_no_shows') IS NULL THEN
        RAISE NOTICE 'transport_no_shows absent - learner FK cleanup skipped';
        RETURN;
    END IF;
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
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['transport_trips','transport_boarding_events','transport_no_shows'] LOOP
        IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE %I ALTER COLUMN "id" DROP DEFAULT', t);
        END IF;
    END LOOP;
    IF to_regclass('public.transport_trips') IS NOT NULL THEN
        ALTER TABLE "transport_trips" ALTER COLUMN "updated_at" DROP DEFAULT;
    END IF;
END $$;
