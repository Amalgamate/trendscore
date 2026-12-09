-- Restores nine foreign keys that the boarding and transport modules declare in
-- schema.prisma but that are missing from the database.
--
-- 20260804050000_phase5_boarding_module creates these tables with the
-- constraints inline, yet the constraints are absent - the migration must have
-- been applied to a database where the tables already existed, so
-- CREATE TABLE IF NOT EXISTS skipped the whole statement including its FKs.
-- Production kept them; anything built from migrations lost them.
--
-- Without these, dormitory_assignments accepts a bed id that belongs to another
-- dormitory, roll call entries accept a deleted roll call, and boarding events
-- accept a nonexistent trip. All nine tables are empty on every database
-- checked, so nothing can be orphaned by adding the constraints.
--
-- Every block checks for the constraint first, so this is a no-op where the FK
-- is already present.

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dormitory_beds_dormitory_fk') THEN
        ALTER TABLE "dormitory_beds" ADD CONSTRAINT "dormitory_beds_dormitory_fk"
            FOREIGN KEY ("dormitory_id") REFERENCES "dormitories"("id") ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dormitory_assignments_dormitory_fk') THEN
        ALTER TABLE "dormitory_assignments" ADD CONSTRAINT "dormitory_assignments_dormitory_fk"
            FOREIGN KEY ("dormitory_id") REFERENCES "dormitories"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dormitory_assignments_bed_fk') THEN
        ALTER TABLE "dormitory_assignments" ADD CONSTRAINT "dormitory_assignments_bed_fk"
            FOREIGN KEY ("bed_id") REFERENCES "dormitory_beds"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'house_master_assignments_dormitory_fk') THEN
        ALTER TABLE "house_master_assignments" ADD CONSTRAINT "house_master_assignments_dormitory_fk"
            FOREIGN KEY ("dormitory_id") REFERENCES "dormitories"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dorm_roll_calls_dormitory_fk') THEN
        ALTER TABLE "dorm_roll_calls" ADD CONSTRAINT "dorm_roll_calls_dormitory_fk"
            FOREIGN KEY ("dormitory_id") REFERENCES "dormitories"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'dorm_roll_call_entries_roll_call_fk') THEN
        ALTER TABLE "dorm_roll_call_entries" ADD CONSTRAINT "dorm_roll_call_entries_roll_call_fk"
            FOREIGN KEY ("roll_call_id") REFERENCES "dorm_roll_calls"("id") ON DELETE CASCADE;
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_trips_route_fk') THEN
        ALTER TABLE "transport_trips" ADD CONSTRAINT "transport_trips_route_fk"
            FOREIGN KEY ("route_id") REFERENCES "transport_routes"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'transport_boarding_events_trip_fk') THEN
        ALTER TABLE "transport_boarding_events" ADD CONSTRAINT "transport_boarding_events_trip_fk"
            FOREIGN KEY ("trip_id") REFERENCES "transport_trips"("id");
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'presence_rule_violations_rule_fk') THEN
        ALTER TABLE "presence_rule_violations" ADD CONSTRAINT "presence_rule_violations_rule_fk"
            FOREIGN KEY ("rule_id") REFERENCES "presence_rules"("id");
    END IF;
END $$;
