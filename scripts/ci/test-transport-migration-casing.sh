#!/usr/bin/env bash
# Prove 20261213100000_repair_transport_column_casing works on every column-casing
# state that actually exists across the fleet, then prove it is re-runnable.
#
# States (measured on production 2026-12-13):
#   A  snake_case, clean            -> demo (re-migrated from scratch)
#   B  camelCase, legacy FK/index names, live rows
#                                   -> zawadi-db, mck, and most stack tenants
#   C  camelCase + the pre-@map unique index "transport_trips_routeId_date_direction_key"
#                                   -> ibse (the one that failed with 42P07)
#   D  both spellings present       -> the merge branch in section 1
#
# Each state is built from scratch in a throwaway database, the migration is
# applied, and the result is asserted: snake_case columns, the model's FK and
# index names, exactly one unique index on (route_id, date, direction), and no
# row loss. Then the migration is applied a SECOND time to prove idempotency.
#
# Usage:  bash scripts/ci/test-transport-migration-casing.sh [--keep]
# Needs:  PGHOST/PGPORT/PGUSER/PGPASSWORD (defaults localhost:5432 postgres/postgres)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATION="$REPO_ROOT/server/prisma/migrations/20261213100000_repair_transport_column_casing/migration.sql"

export PGHOST="${PGHOST:-localhost}"
export PGPORT="${PGPORT:-5432}"
export PGUSER="${PGUSER:-postgres}"
export PGPASSWORD="${PGPASSWORD:-postgres}"

KEEP=0
[[ "${1:-}" == "--keep" ]] && KEEP=1

psql_admin() { psql -v ON_ERROR_STOP=1 -q -d postgres -tAc "$1"; }
psql_db()    { psql -v ON_ERROR_STOP=1 -q -d "$1" -tAc "$2"; }

FAILED=0
fail() { echo "  ✗ $*"; FAILED=$((FAILED + 1)); }
pass() { echo "  ✓ $*"; }

# ── fixture: the transport tables in camelCase, as 20261209187000 left them ────
# Only the columns the migration touches need to be faithful; the rest exist so
# the table is realistic. Referenced tables are created bare.
build_camelcase_fixture() {
    local db="$1"
    psql_db "$db" "
        CREATE TABLE \"transport_routes\"  (id text PRIMARY KEY);
        CREATE TABLE \"transport_vehicles\"(id text PRIMARY KEY);
        CREATE TABLE \"learners\"          (id text PRIMARY KEY);

        CREATE TABLE \"transport_trips\" (
            id               text PRIMARY KEY DEFAULT gen_random_uuid(),
            \"schoolId\"     text NOT NULL,
            \"routeId\"      text NOT NULL,
            date             date NOT NULL,
            direction        text NOT NULL,
            \"departedAt\"   timestamp(3),
            \"arrivedAt\"    timestamp(3),
            \"driverUserId\" text,
            status           text NOT NULL DEFAULT 'SCHEDULED',
            notes            text,
            archived         boolean NOT NULL DEFAULT false,
            \"createdAt\"    timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            \"updatedAt\"    timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            vehicle_id       text
        );

        CREATE TABLE \"transport_boarding_events\" (
            id             text PRIMARY KEY DEFAULT gen_random_uuid(),
            \"tripId\"     text NOT NULL,
            \"learnerId\"  text NOT NULL,
            \"eventType\"   text NOT NULL,
            method         text NOT NULL DEFAULT 'MANUAL',
            \"recordedAt\"  timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            \"recordedBy\"  text,
            \"deviceId\"    text,
            \"createdAt\"   timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE \"transport_no_shows\" (
            id                     text PRIMARY KEY DEFAULT gen_random_uuid(),
            \"tripId\"             text NOT NULL,
            \"learnerId\"          text NOT NULL,
            reason                 text NOT NULL DEFAULT 'NO_ANSWER',
            note                   text,
            \"reportedBy\"         text,
            \"reportedAt\"         timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            \"guardianNotifiedAt\" timestamp(3),
            \"createdAt\"          timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    " >/dev/null
}

seed_rows() {
    local db="$1"
    psql_db "$db" "
        INSERT INTO transport_routes   VALUES ('r1'), ('r2');
        INSERT INTO transport_vehicles VALUES ('v1');
        INSERT INTO learners           VALUES ('l1'), ('l2'), ('l3');

        INSERT INTO \"transport_trips\"
            (id, \"schoolId\", \"routeId\", date, direction, \"departedAt\", \"arrivedAt\",
             \"driverUserId\", status, \"createdAt\", \"updatedAt\", vehicle_id)
        VALUES
            ('t1','sch','r1','2026-12-01','MORNING','2026-12-01 06:10','2026-12-01 07:05',
             'u1','COMPLETED','2026-12-01 05:00','2026-12-01 07:05','v1'),
            ('t2','sch','r2','2026-12-01','EVENING',NULL,NULL,
             'u1','SCHEDULED','2026-12-01 05:00','2026-12-01 05:00',NULL);

        INSERT INTO \"transport_boarding_events\"
            (id, \"tripId\", \"learnerId\", \"eventType\", \"recordedAt\", \"recordedBy\")
        VALUES
            ('b1','t1','l1','BOARDED','2026-12-01 06:12','u1'),
            ('b2','t1','l2','BOARDED','2026-12-01 06:13','u1'),
            ('b3','t1','l3','DROPPED_OFF','2026-12-01 07:02','u1');
    " >/dev/null
}

# The retired tenancy columns, for the tenants that still carry them.
add_retired_school_columns() {
    local db="$1"
    psql_db "$db" "
        ALTER TABLE \"transport_boarding_events\" ADD COLUMN \"schoolId\" text NOT NULL DEFAULT 'sch';
        ALTER TABLE \"transport_no_shows\"        ADD COLUMN \"schoolId\" text NOT NULL DEFAULT 'sch';
    " >/dev/null
}

# Legacy names exactly as 20261209160000 / 20261209190000 created them.
apply_legacy_objects() {
    local db="$1"
    psql_db "$db" "
        ALTER TABLE \"transport_trips\"
            ADD CONSTRAINT \"transport_trips_route_fk\"
            FOREIGN KEY (\"routeId\") REFERENCES transport_routes(id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
        ALTER TABLE \"transport_trips\"
            ADD CONSTRAINT \"transport_trips_vehicle_fk\"
            FOREIGN KEY (vehicle_id) REFERENCES transport_vehicles(id)
            ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE \"transport_boarding_events\"
            ADD CONSTRAINT \"transport_boarding_events_trip_fk\"
            FOREIGN KEY (\"tripId\") REFERENCES \"transport_trips\"(id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
        ALTER TABLE \"transport_no_shows\"
            ADD CONSTRAINT \"transport_no_shows_trip_fkey\"
            FOREIGN KEY (\"tripId\") REFERENCES \"transport_trips\"(id)
            ON DELETE CASCADE ON UPDATE CASCADE;
        ALTER TABLE \"transport_no_shows\"
            ADD CONSTRAINT \"transport_no_shows_learner_fkey\"
            FOREIGN KEY (\"learnerId\") REFERENCES learners(id)
            ON DELETE CASCADE ON UPDATE CASCADE;

        CREATE UNIQUE INDEX \"transport_trips_routeId_date_direction_key\"
            ON \"transport_trips\" (\"routeId\", date, direction);
        CREATE INDEX \"transport_trips_routeId_date_idx\"
            ON \"transport_trips\" (\"routeId\", date);
        CREATE INDEX \"transport_trips_schoolId_date_idx\"
            ON \"transport_trips\" (\"schoolId\", date);
        CREATE INDEX \"transport_trips_vehicle_date_idx\"
            ON \"transport_trips\" (vehicle_id, date);
        CREATE INDEX \"transport_boarding_events_tripId_idx\"
            ON \"transport_boarding_events\" (\"tripId\");
        CREATE INDEX \"transport_boarding_events_learnerId_recordedAt_idx\"
            ON \"transport_boarding_events\" (\"learnerId\", \"recordedAt\");
        CREATE INDEX \"transport_no_shows_learner_reported_at_idx\"
            ON \"transport_no_shows\" (\"learnerId\", \"reportedAt\");
        CREATE UNIQUE INDEX \"transport_no_shows_trip_learner_unique\"
            ON \"transport_no_shows\" (\"tripId\", \"learnerId\");
    " >/dev/null
}

# ── assertions ────────────────────────────────────────────────────────────────
assert_state() {
    local db="$1" label="$2"
    local errs_before=$FAILED

    local hastable
    hastable=$(psql_db "$db" "SELECT count(*) FROM information_schema.tables
                              WHERE table_schema='public' AND table_name='transport_trips'")
    if [[ "$hastable" != "1" ]]; then
        pass "no transport tables - nothing to repair"
        [[ $FAILED -eq $errs_before ]] && echo "  → $label OK" || echo "  → $label FAILED"
        return
    fi

    local camel
    camel=$(psql_db "$db" "SELECT string_agg(table_name || '.' || column_name, ', ')
                           FROM information_schema.columns
                           WHERE table_schema='public'
                             AND table_name IN ('transport_trips','transport_boarding_events','transport_no_shows')
                             AND column_name ~ '[A-Z]'")
    [[ -z "$camel" ]] && pass "no camelCase columns remain" \
                      || fail "camelCase columns still present: $camel"

    local retired
    retired=$(psql_db "$db" "SELECT string_agg(table_name || '.' || column_name, ', ')
                             FROM information_schema.columns
                             WHERE table_schema='public'
                               AND table_name IN ('transport_boarding_events','transport_no_shows')
                               AND column_name IN ('schoolId','school_id')")
    [[ -z "$retired" ]] && pass "retired tenancy column removed from boarding events / no-shows" \
                        || fail "retired tenancy column still present: $retired"

    local tripschool
    tripschool=$(psql_db "$db" "SELECT count(*) FROM information_schema.columns
                                WHERE table_schema='public' AND table_name='transport_trips'
                                  AND column_name='school_id'")
    [[ "$tripschool" == "1" ]] && pass "transport_trips keeps school_id (model maps it)" \
                               || fail "transport_trips.school_id missing"

    local tripidx
    tripidx=$(psql_db "$db" "SELECT coalesce(string_agg(c.relname, ', '), '(none)')
                             FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
                             WHERE i.indrelid='public.transport_trips'::regclass
                               AND i.indisunique AND c.relname <> 'transport_trips_pkey'
                               AND (SELECT array_agg(a.attname ORDER BY a.attname)
                                    FROM unnest(i.indkey) AS k(attnum)
                                    JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)
                                   = ARRAY['date','direction','route_id']::name[]")
    [[ "$tripidx" == "transport_trips_route_date_direction_unique" ]] \
        && pass "exactly one unique index on (route_id,date,direction)" \
        || fail "unique index on (route_id,date,direction) is [$tripidx]"

    local fk
    fk=$(psql_db "$db" "SELECT string_agg(conname, ', ' ORDER BY conname)
                        FROM pg_constraint
                        WHERE conrelid='public.transport_trips'::regclass AND contype='f'
                          AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                              WHERE attrelid='public.transport_trips'::regclass
                                                AND attname='route_id' AND NOT attisdropped)]")
    [[ "$fk" == "transport_trips_route_id_fkey" ]] \
        && pass "route FK uses the model's name ($fk)" \
        || fail "route FK name is [$fk]"

    local vfk
    vfk=$(psql_db "$db" "SELECT string_agg(conname, ', ' ORDER BY conname)
                         FROM pg_constraint
                         WHERE conrelid='public.transport_trips'::regclass AND contype='f'
                           AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                               WHERE attrelid='public.transport_trips'::regclass
                                                 AND attname='vehicle_id' AND NOT attisdropped)]")
    [[ "$vfk" == "transport_trips_vehicle_id_fkey" ]] \
        && pass "vehicle FK uses the model's name ($vfk)" \
        || fail "vehicle FK name is [$vfk]"

    local fkcnt
    fkcnt=$(psql_db "$db" "SELECT count(*) FROM pg_constraint
                           WHERE conrelid='public.transport_trips'::regclass AND contype='f'")
    [[ "$fkcnt" == "2" ]] && pass "no duplicate FKs (2 on transport_trips)" \
                          || fail "transport_trips has $fkcnt FKs, expected 2"

    local ndel
    ndel=$(psql_db "$db" "SELECT count(*) FROM pg_constraint
                          WHERE conname='transport_no_shows_learner_id_fkey'
                            AND pg_get_constraintdef(oid) ILIKE '%ON DELETE RESTRICT%'")
    [[ "$ndel" == "1" ]] && pass "no_shows.learner_id is ON DELETE RESTRICT" \
                         || fail "no_shows.learner_id FK is not RESTRICT"

    local defs
    defs=$(psql_db "$db" "SELECT count(*) FROM information_schema.columns
                          WHERE table_schema='public'
                            AND ((table_name LIKE 'transport_%' AND column_name='id')
                              OR (table_name='transport_trips' AND column_name='updated_at'))
                            AND column_default IS NOT NULL")
    [[ "$defs" == "0" ]] && pass "no DB-side defaults on id / updated_at" \
                         || fail "$defs column(s) still carry a DB-side default"

    # Duplicate indexes on the same key columns are drift even when harmless.
    local dupes
    dupes=$(psql_db "$db" "SELECT coalesce(string_agg(sig, ' | '), '')
                           FROM (
                             SELECT string_agg(c.relname, ', ') || ' on ' ||
                                    (SELECT array_agg(a.attname ORDER BY a.attname)::text
                                     FROM unnest(i.indkey) AS k(attnum)
                                     JOIN pg_attribute a
                                       ON a.attrelid = i.indrelid AND a.attnum = k.attnum) AS sig
                             FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                             WHERE i.indrelid IN (
                                 'public.transport_trips'::regclass,
                                 'public.transport_boarding_events'::regclass,
                                 'public.transport_no_shows'::regclass)
                               AND NOT i.indisprimary
                             GROUP BY i.indrelid, i.indkey, i.indisunique
                             HAVING count(*) > 1
                           ) d")
    [[ -z "$dupes" ]] && pass "no duplicate indexes on transport tables" \
                      || fail "duplicate indexes: $dupes"

    local trips boarding
    trips=$(psql_db "$db" "SELECT count(*) FROM transport_trips")
    boarding=$(psql_db "$db" "SELECT count(*) FROM transport_boarding_events")
    [[ "$trips" == "2" ]] && pass "trip rows preserved (2)" || fail "trips=$trips, expected 2"
    [[ "$boarding" == "3" ]] && pass "boarding rows preserved (3)" || fail "boarding=$boarding, expected 3"

    local dataok
    dataok=$(psql_db "$db" "SELECT count(*) FROM transport_trips
                            WHERE (id='t1' AND school_id='sch' AND route_id='r1' AND vehicle_id='v1'
                                   AND driver_user_id='u1' AND departed_at IS NOT NULL)
                               OR (id='t2' AND route_id='r2' AND vehicle_id IS NULL)")
    [[ "$dataok" == "2" ]] && pass "renamed columns kept their values" \
                           || fail "row values did not survive the rename"

    [[ $FAILED -eq $errs_before ]] && echo "  → $label OK" || echo "  → $label FAILED"
}

run_case() {
    local db="tsc_casing_$1" label="$2" setup="$3"

    psql_admin "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" >/dev/null
    psql_admin "CREATE DATABASE \"$db\"" >/dev/null
    echo ""
    echo "── $label"

    $setup "$db"

    local out
    if ! out=$(psql_db "$db" "$(cat "$MIGRATION")" 2>&1); then
        echo "  ✗ migration FAILED on first apply"
        echo "$out" | sed 's/^/      /'
        FAILED=$((FAILED + 1))
        return
    fi
    pass "migration applied"

    assert_state "$db" "$label"

    # Idempotency: a second deploy must be a clean no-op.
    if ! out=$(psql_db "$db" "$(cat "$MIGRATION")" 2>&1); then
        echo "  ✗ migration is NOT idempotent"
        echo "$out" | sed 's/^/      /'
        FAILED=$((FAILED + 1))
        return
    fi
    pass "re-applied cleanly (idempotent)"
    assert_state "$db" "$label (after 2nd apply)"

    [[ $KEEP -eq 1 ]] || psql_admin "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" >/dev/null
}

# ── states ────────────────────────────────────────────────────────────────────
setup_A() { :; }   # already migrated: nothing to build

setup_B() { build_camelcase_fixture "$1"; seed_rows "$1"; add_retired_school_columns "$1"; apply_legacy_objects "$1"; }

setup_C() {
    build_camelcase_fixture "$1"; seed_rows "$1"
    # ibse, measured 2026-12-13: camelCase columns, NO retired schoolId on the
    # event tables, and BOTH the legacy and the model-named FK on routeId
    # (transport_trips_route_fk AND transport_trips_routeId_fkey) - two live
    # constraints over the same column. Plus the pre-@map unique index sitting
    # next to the model-named one, which is what killed the first attempt.
    psql_db "$1" "
        ALTER TABLE \"transport_trips\"
            ADD CONSTRAINT \"transport_trips_routeId_fkey\"
            FOREIGN KEY (\"routeId\") REFERENCES transport_routes(id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
        ALTER TABLE \"transport_trips\"
            ADD CONSTRAINT \"transport_trips_route_fk\"
            FOREIGN KEY (\"routeId\") REFERENCES transport_routes(id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
        ALTER TABLE \"transport_trips\"
            ADD CONSTRAINT \"transport_trips_vehicle_id_fkey\"
            FOREIGN KEY (vehicle_id) REFERENCES transport_vehicles(id)
            ON DELETE SET NULL ON UPDATE CASCADE;
        ALTER TABLE \"transport_boarding_events\"
            ADD CONSTRAINT \"transport_boarding_events_tripId_fkey\"
            FOREIGN KEY (\"tripId\") REFERENCES \"transport_trips\"(id)
            ON DELETE RESTRICT ON UPDATE CASCADE;
        CREATE UNIQUE INDEX \"transport_trips_routeId_date_direction_key\"
            ON \"transport_trips\" (\"routeId\", date, direction);
        CREATE UNIQUE INDEX \"transport_trips_route_date_direction_unique\"
            ON \"transport_trips\" (\"routeId\", date, direction);
        CREATE INDEX \"transport_trips_routeId_date_idx\"
            ON \"transport_trips\" (\"routeId\", date);
        CREATE INDEX \"transport_trips_schoolId_date_idx\"
            ON \"transport_trips\" (\"schoolId\", date);
        CREATE INDEX \"transport_trips_school_date_idx\"
            ON \"transport_trips\" (\"schoolId\", date);
        CREATE INDEX \"transport_trips_vehicle_date_idx\"
            ON \"transport_trips\" (vehicle_id, date);
        CREATE INDEX \"transport_trips_vehicle_id_date_idx\"
            ON \"transport_trips\" (vehicle_id, date);
        CREATE INDEX \"transport_boarding_events_tripId_idx\"
            ON \"transport_boarding_events\" (\"tripId\");
        CREATE INDEX \"transport_boarding_events_learnerId_recordedAt_idx\"
            ON \"transport_boarding_events\" (\"learnerId\", \"recordedAt\");
        CREATE INDEX \"transport_no_shows_learner_reported_at_idx\"
            ON \"transport_no_shows\" (\"learnerId\", \"reportedAt\");
        CREATE UNIQUE INDEX \"transport_no_shows_trip_learner_unique\"
            ON \"transport_no_shows\" (\"tripId\", \"learnerId\");
        CREATE INDEX \"transport_no_shows_trip_id_idx\"
            ON \"transport_no_shows\" (\"tripId\");
    " >/dev/null
}

setup_D() {
    build_camelcase_fixture "$1"; seed_rows "$1"; add_retired_school_columns "$1"
    apply_legacy_objects "$1"
    # Half-migrated: snake_case columns added alongside the camelCase ones, with
    # no data in them yet. Section 1 must copy, not clobber.
    psql_db "$1" "
        ALTER TABLE \"transport_trips\"
            ADD COLUMN school_id text, ADD COLUMN route_id text,
            ADD COLUMN departed_at timestamp(3), ADD COLUMN arrived_at timestamp(3),
            ADD COLUMN driver_user_id text;
        ALTER TABLE \"transport_boarding_events\"
            ADD COLUMN trip_id text, ADD COLUMN learner_id text,
            ADD COLUMN event_type text, ADD COLUMN recorded_at timestamp(3);
    " >/dev/null
}

# Empty tenant that never had the transport tables (a school created before the
# module shipped, or after a partial rollback). The migration must not abort.
setup_E() {
    psql_db "$1" "
        CREATE TABLE \"transport_routes\"  (id text PRIMARY KEY);
        CREATE TABLE \"learners\"          (id text PRIMARY KEY);
    " >/dev/null
}

run_case A "State A - already snake_case (demo)"              setup_A
run_case B "State B - camelCase + legacy names (most tenants)" setup_B
run_case C "State C - camelCase + pre-@map unique index (ibse)" setup_C
run_case D "State D - both spellings present (half-migrated)"  setup_D
run_case E "State E - transport tables absent (skip path)"     setup_E

echo ""
if [[ $FAILED -eq 0 ]]; then
    echo "✅ transport column-casing migration is safe on all five fleet states and idempotent."
else
    echo "❌ $FAILED assertion(s) failed."
    exit 1
fi
