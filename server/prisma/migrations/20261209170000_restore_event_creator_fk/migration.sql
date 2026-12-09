-- Restores the events.creatorId foreign key, which schema.prisma declares but
-- the database does not have.
--
-- 20260324000000_add_events_table created "events" and 20260411110000 added
-- columns to it, but neither ever added the creator FK - the model declares
-- creator User @relation("EventCreator", ..., onDelete: Cascade) and the
-- constraint was simply never created. Production carries it; anything built
-- from migrations does not.
--
-- The FK cannot be added while rows point at users that do not exist, so any
-- orphaned creatorId is re-pointed at a real administrator first. Seeded demo
-- rows are the usual culprits: they carry a literal placeholder id like
-- 'test-settings-admin-id'. The original value is kept in the row's description
-- so nothing is silently lost.

DO $$
DECLARE
    fallback_id TEXT;
    orphans     INTEGER;
BEGIN
    SELECT count(*) INTO orphans
    FROM "events" e
    LEFT JOIN "users" u ON u.id = e."creatorId"
    WHERE u.id IS NULL;

    IF orphans > 0 THEN
        SELECT id INTO fallback_id FROM "users" WHERE role = 'SUPER_ADMIN' ORDER BY "createdAt" LIMIT 1;
        IF fallback_id IS NULL THEN
            SELECT id INTO fallback_id FROM "users" ORDER BY "createdAt" LIMIT 1;
        END IF;

        IF fallback_id IS NULL THEN
            RAISE NOTICE 'events.creatorId: % orphaned row(s) but no user exists to re-point them at; skipping the FK', orphans;
        ELSE
            UPDATE "events" e
               SET "description" = COALESCE(e."description" || E'\n\n', '')
                                    || '[migration] creatorId ' || e."creatorId" || ' did not exist; re-pointed to ' || fallback_id,
                   "creatorId"   = fallback_id
             WHERE NOT EXISTS (SELECT 1 FROM "users" u WHERE u.id = e."creatorId");
            RAISE NOTICE 'events.creatorId: re-pointed % orphaned row(s) to %', orphans, fallback_id;
        END IF;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'events_creatorId_fkey')
       AND NOT EXISTS (SELECT 1 FROM "events" e LEFT JOIN "users" u ON u.id = e."creatorId" WHERE u.id IS NULL) THEN
        ALTER TABLE "events" ADD CONSTRAINT "events_creatorId_fkey"
            FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE;
    END IF;
END $$;
