#!/usr/bin/env bash
# Audit the transport_* tables on every live tenant: column casing, FK names,
# index names. Read-only. Used to prove 20261213100000 covers the real fleet
# before it is rolled out, instead of guessing at the states that exist.
#
# Usage: bash scripts/audit-transport-schema.sh

set -uo pipefail

ssh production 'bash -s' <<'REMOTE'
set -uo pipefail

containers=$(sudo docker ps --format '{{.Names}}' | grep -Ei -- '-db-1$|^zawadi-db$|db$' | sort -u)

for c in $containers; do
    # Credentials differ per tenant - read them from the container, never guess.
    envs=$(sudo docker inspect "$c" --format '{{range .Config.Env}}{{println .}}{{end}}')
    user=$(printf '%s\n' "$envs" | sed -n 's/^POSTGRES_USER=//p' | head -1)
    db=$(printf '%s\n' "$envs"   | sed -n 's/^POSTGRES_DB=//p'   | head -1)
    [ -n "$user" ] || user=postgres
    [ -n "$db" ]   || db=postgres

    psqlcmd() { sudo docker exec "$c" psql -U "$user" -d "$db" -tAc "$1"; }

    has=$(psqlcmd "SELECT count(*) FROM information_schema.tables
                   WHERE table_schema='public' AND table_name='transport_trips'")
    if [ "$has" != "1" ]; then
        echo "── $c ($db): no transport tables"
        continue
    fi

    echo "── $c ($db)"

    echo "   camelCase columns:"
    psqlcmd "SELECT '     ' || table_name || '.' || column_name
             FROM information_schema.columns
             WHERE table_schema='public'
               AND table_name IN ('transport_trips','transport_boarding_events','transport_no_shows')
               AND column_name ~ '[A-Z]' ORDER BY 1" | sed '/^$/d'

    echo "   retired schoolId:"
    psqlcmd "SELECT '     ' || table_name || '.' || column_name
             FROM information_schema.columns
             WHERE table_schema='public'
               AND table_name IN ('transport_boarding_events','transport_no_shows')
               AND column_name IN ('schoolId','school_id')" | sed '/^$/d'

    echo "   FKs:"
    psqlcmd "SELECT '     ' || conrelid::regclass::text || ' ' || conname
             FROM pg_constraint
             WHERE conrelid::regclass::text IN
                   ('transport_trips','transport_boarding_events','transport_no_shows')
               AND contype='f' ORDER BY 1" | sed '/^$/d'

    echo "   unique on (route,date,direction):"
    psqlcmd "SELECT '     ' || c.relname || CASE WHEN EXISTS (
                 SELECT 1 FROM pg_constraint k WHERE k.conindid=c.oid) THEN ' [constraint]'
                 ELSE ' [bare index]' END
             FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
             WHERE i.indrelid='public.transport_trips'::regclass AND i.indisunique
               AND (SELECT array_agg(a.attname ORDER BY a.attname)
                    FROM unnest(i.indkey) AS k(attnum)
                    JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=k.attnum)
                   = ARRAY['date','direction','route_id']::name[]" | sed '/^$/d'

    echo "   rows: $(psqlcmd "SELECT 'trips=' || count(*) FROM transport_trips") \
$(psqlcmd "SELECT 'boarding=' || count(*) FROM transport_boarding_events")"
    echo ""
done
REMOTE
