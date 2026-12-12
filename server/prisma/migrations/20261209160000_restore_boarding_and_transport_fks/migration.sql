-- Ensures nine foreign keys that the boarding and transport modules declare in
-- schema.prisma exist in the database.
--
-- 20260804050000_phase5_boarding_module creates these tables with the
-- constraints inline, yet on some databases the constraints are absent - that
-- migration must have been applied to a database where the tables already
-- existed, so CREATE TABLE IF NOT EXISTS skipped the whole statement including
-- its FKs.
--
-- IMPORTANT: the check is by *definition* (table + column + referenced table),
-- not by constraint name. The original version of this migration guarded on
-- names like 'presence_rule_violations_rule_fk', but every database that has
-- these FKs carries them under Prisma's generated name instead
-- ('presence_rule_violations_ruleId_fkey'), so the guard never matched and the
-- migration tried to re-add an FK that already existed. Where the local column
-- had meanwhile been renamed to camelCase the ADD CONSTRAINT then failed with
-- 42703 'column "rule_id" ... does not exist', which is what blocked deploys on
-- ibse / alrahma / mwangaza-cs.
--
-- The column name is resolved from the live catalog as well, because these
-- tables are mid-migration from snake_case to camelCase (see
-- 20261209187000_rename_presence_sms_transport_columns): transport_trips.route_id
-- and transport_boarding_events.trip_id are still snake_case on several
-- databases while their siblings are already camelCase.
--
-- Every block is guarded and resolves to a no-op when the FK already exists, so
-- this is safe to re-run against any database in the fleet.

DO $$
DECLARE
    -- (child table, snake_case column, camelCase column, parent table)
    spec  RECORD;
    col   TEXT;
BEGIN
    FOR spec IN
        SELECT * FROM (VALUES
            ('dormitory_beds',              'dormitory_id', 'dormitoryId', 'dormitories'),
            ('dormitory_assignments',       'dormitory_id', 'dormitoryId', 'dormitories'),
            ('dormitory_assignments',       'bed_id',       'bedId',       'dormitory_beds'),
            ('house_master_assignments',    'dormitory_id', 'dormitoryId', 'dormitories'),
            ('dorm_roll_calls',             'dormitory_id', 'dormitoryId', 'dormitories'),
            ('dorm_roll_call_entries',      'roll_call_id', 'rollCallId',  'dorm_roll_calls'),
            ('transport_trips',             'route_id',     'routeId',     'transport_routes'),
            ('transport_boarding_events',   'trip_id',      'tripId',      'transport_trips'),
            ('presence_rule_violations',    'rule_id',      'ruleId',      'presence_rules')
        ) AS t(tbl, snake_col, camel_col, parent_tbl)
    LOOP
        -- Skip tables that do not exist on this database at all.
        IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                        WHERE table_schema = 'public' AND table_name = spec.tbl) THEN
            CONTINUE;
        END IF;

        -- Resolve whichever spelling this database actually uses.
        col := NULL;
        IF EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = spec.tbl
                      AND column_name = spec.snake_col) THEN
            col := spec.snake_col;
        ELSIF EXISTS (SELECT 1 FROM information_schema.columns
                    WHERE table_schema = 'public' AND table_name = spec.tbl
                      AND column_name = spec.camel_col) THEN
            col := spec.camel_col;
        END IF;

        -- Column absent: nothing to constrain, and nothing to fail on.
        IF col IS NULL THEN
            CONTINUE;
        END IF;

        -- Already constrained (under ANY name)? Then there is nothing to do.
        IF EXISTS (
            SELECT 1
            FROM pg_constraint c
            JOIN pg_attribute a
              ON a.attrelid = c.conrelid
             AND a.attnum = ANY (c.conkey)
            WHERE c.contype = 'f'
              AND c.conrelid = format('public.%I', spec.tbl)::regclass
              AND c.confrelid = format('public.%I', spec.parent_tbl)::regclass
              AND a.attname = col
        ) THEN
            CONTINUE;
        END IF;

        EXECUTE format(
            'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I("id")',
            spec.tbl,
            spec.tbl || '_' || col || '_fk',
            col,
            spec.parent_tbl
        );
    END LOOP;
END $$;
