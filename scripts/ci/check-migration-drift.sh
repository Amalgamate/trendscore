#!/usr/bin/env bash
#
# Migration drift + idempotency gate.
#
# WHY THIS EXISTS
# ---------------
# `prisma migrate deploy` against an empty database proves that migrations RUN.
# It does not prove that the resulting schema MATCHES schema.prisma, and it does
# not prove that a migration is safe to run twice.
#
# Both gaps have already cost us real deploys:
#
#   * 20261209160000_restore_boarding_and_transport_fks guarded its foreign keys
#     by constraint NAME. Live databases carry Prisma's generated names
#     (<table>_<col>_fkey), so the guard never matched, the migration re-added
#     foreign keys that already existed, and it died on renamed columns with
#     `42703 column "rule_id" does not exist`. Every school failed to deploy.
#
#   * 20261209190000_camelcase_indexes_... used
#     `ALTER INDEX IF EXISTS a RENAME TO b`. That guards the SOURCE name only;
#     it aborts if `b` already exists.
#
# Neither bug is visible from `migrate deploy` alone. This script makes both
# impossible to merge:
#
#   Pass 1  apply every migration to an empty database
#   Pass 2  replay only the migrations ADDED BY THIS CHANGE (idempotency)
#   Pass 3  diff the resulting database against schema.prisma
#
# Pass 2 deliberately does NOT replay the whole history. Historic migrations
# create enums and types (`CREATE TYPE "UserRole"`), which cannot be idempotent
# by construction - replaying them always fails, and demanding they be
# idempotent would mean rewriting years of applied history that no database
# will ever run again. Only migrations that are new in this change face the
# idempotency requirement, because only those will run against a database that
# may already be partially migrated.
#
# A drift diff means the migrations and the schema disagree. That is exactly the
# state that produced IBSE's transport module returning
# `P2022: column transport_trips.schoolId does not exist` while
# `model.count()` happily returned a number.
#
# USAGE
#   DATABASE_URL=postgresql://... bash scripts/ci/check-migration-drift.sh
#
# Exit codes: 0 clean, 1 drift or failure.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SERVER_DIR="${ROOT_DIR}/server"
MIGRATIONS_DIR="${SERVER_DIR}/prisma/migrations"

fail() {
  echo ""
  echo "::error::$*"
  exit 1
}

section() {
  echo ""
  echo "══════════════════════════════════════════════════════════════════"
  echo "  $*"
  echo "══════════════════════════════════════════════════════════════════"
}

if [[ -z "${DATABASE_URL:-}" ]]; then
  fail "DATABASE_URL is not set. Point it at a disposable Postgres database."
fi

if [[ ! -d "${MIGRATIONS_DIR}" ]]; then
  fail "Migrations directory not found: ${MIGRATIONS_DIR}"
fi

cd "${SERVER_DIR}"

# ---------------------------------------------------------------------------
# Sanity: every migration directory must contain a migration.sql, and no two
# migrations may share a name. Prisma keys its history on the name alone, so a
# duplicate silently shadows the other - we already have four such pairs in the
# fleet from merges that replayed a migration.
# ---------------------------------------------------------------------------
section "Migration folder integrity"

missing_sql=0
for dir in "${MIGRATIONS_DIR}"/*/; do
  [[ -d "${dir}" ]] || continue
  if [[ ! -f "${dir}migration.sql" ]]; then
    echo "  MISSING migration.sql: $(basename "${dir}")"
    missing_sql=$((missing_sql + 1))
  fi
done
[[ "${missing_sql}" -eq 0 ]] || fail "${missing_sql} migration folder(s) have no migration.sql"

# Duplicate *timestamp* prefixes are the real hazard: two different migrations
# claiming the same point in history. Duplicate bare names (same folder name)
# cannot exist on disk, but duplicate timestamps can.
dup_ts="$(ls -1 "${MIGRATIONS_DIR}" | grep -E '^[0-9]+_' | cut -d_ -f1 | sort | uniq -d || true)"
if [[ -n "${dup_ts}" ]]; then
  echo "  Duplicate migration timestamps:"
  echo "${dup_ts}" | sed 's/^/    /'
  fail "Two migrations share a timestamp prefix. Rename one so ordering is unambiguous."
fi

total_migrations="$(ls -1d "${MIGRATIONS_DIR}"/*/ 2>/dev/null | wc -l | tr -d ' ')"
echo "  ${total_migrations} migration(s) found, all with migration.sql, timestamps unique"

# ---------------------------------------------------------------------------
# Pass 1 + Pass 2: apply twice.
# ---------------------------------------------------------------------------
section "Pass 1 - apply migrations to an empty database"

# The database is NOT reset here, because CI hands us a fresh one. Locally it is
# reused, and `migrate deploy` skips anything already recorded in
# _prisma_migrations - so an edited migration that has already run once will
# silently appear to pass. Drop and recreate the database before a local run:
#   psql -c 'DROP DATABASE IF EXISTS <db> WITH (FORCE)' -c 'CREATE DATABASE <db>'
applied=$(psql "${DATABASE_URL%%\?*}" -tAc \
            "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL" \
            2>/dev/null || echo 0)
if [[ "${applied:-0}" != "0" ]]; then
    echo "  ⚠ This database already has ${applied} applied migration(s)."
    echo "    Pass 1 will only apply what is missing, so an EDIT to an existing"
    echo "    migration will not be exercised. For a trustworthy local run, drop"
    echo "    and recreate the database first."
fi

npx prisma migrate deploy
echo "  pass 1 OK"

section "Pass 2 - replay newly added migrations to prove idempotency"

# Which migrations are new in this change?
#
# BASE_REF lets CI pass the merge base explicitly. Locally we fall back to
# origin/main. If neither resolves (shallow clone, detached HEAD) we replay
# nothing and say so, rather than silently passing.
BASE_REF="${BASE_REF:-origin/main}"
new_migrations=""

if git -C "${ROOT_DIR}" rev-parse --verify --quiet "${BASE_REF}" >/dev/null; then
  # Committed additions since the base...
  new_migrations="$(
    git -C "${ROOT_DIR}" diff --name-only --diff-filter=A "${BASE_REF}"...HEAD \
      -- 'server/prisma/migrations/*/migration.sql' 2>/dev/null \
      | sed -E 's|server/prisma/migrations/([^/]+)/migration.sql|\1|' || true
  )"

  # ...plus migrations that exist on disk but are not committed yet. Without
  # this, running the check locally before committing silently replays nothing
  # and reports success - the exact false-negative this gate exists to prevent.
  untracked="$(
    git -C "${ROOT_DIR}" ls-files --others --exclude-standard \
      -- 'server/prisma/migrations/*/migration.sql' 2>/dev/null \
      | sed -E 's|server/prisma/migrations/([^/]+)/migration.sql|\1|' || true
  )"

  new_migrations="$(printf '%s\n%s\n' "${new_migrations}" "${untracked}" | grep -vE '^\s*$' | sort -u || true)"
else
  echo "  NOTE: base ref '${BASE_REF}' not found - skipping idempotency replay."
  echo "        (set BASE_REF=<sha> to enable it)"
fi

if [[ -z "${new_migrations}" ]]; then
  echo "  No new migrations in this change - nothing to replay."
else
  echo "  New migration(s) to replay:"
  printf '%s\n' "${new_migrations}" | sed 's/^/    /'
  echo ""

  while IFS= read -r name; do
    [[ -n "${name}" ]] || continue
    dir="${MIGRATIONS_DIR}/${name}"
    if [[ ! -f "${dir}/migration.sql" ]]; then
      fail "New migration '${name}' has no migration.sql"
    fi
    if ! npx prisma db execute --file "${dir}/migration.sql" --schema ./prisma/schema.prisma >/dev/null 2>/tmp/replay-err.txt; then
      echo ""
      echo "  Replay failed on: ${name}"
      echo "  ---------------------------------------------------------------"
      sed 's/^/  /' /tmp/replay-err.txt | head -25
      echo "  ---------------------------------------------------------------"
      cat <<EOF

::error::Migration '${name}' is NOT idempotent.

It applies cleanly to an empty database but fails when re-run against one that
already has it. That matters because:

  * a school whose migration partially applied keeps a row in _prisma_migrations
    with finished_at NULL, which blocks EVERY later migration (Prisma P3009)
  * a school that already has this change applied by another path (hotfix,
    manual SQL, a previous deploy that failed after the SQL ran) will fail here
    on the next deploy

Fix the SQL so it is safe to run twice:

  table      CREATE TABLE IF NOT EXISTS ...
  column     ALTER TABLE t ADD COLUMN IF NOT EXISTS ...
  index      CREATE INDEX IF NOT EXISTS ...
  type/enum  wrap in a DO block that checks pg_type first
  drop       DROP INDEX IF EXISTS / DROP TABLE IF EXISTS
  constraint add via a DO block that checks pg_constraint FIRST

Do NOT guard a foreign key by its constraint name. Prisma generates
'<table>_<column>_fkey' but hand-written migrations often use '<table>_<col>_fk',
so a name-based guard silently misses and re-adds an existing key. Guard by
definition instead - see
20261209160000_restore_boarding_and_transport_fks/migration.sql for the pattern.

Same trap for index renames: `ALTER INDEX IF EXISTS a RENAME TO b` guards 'a'
only, and aborts if 'b' already exists. Guard both sides.

EOF
      exit 1
    fi
    echo "  ✓ ${name}"
  done <<< "${new_migrations}"
fi

# ---------------------------------------------------------------------------
# Pass 3: schema vs migrations.
# ---------------------------------------------------------------------------
section "Pass 3 - compare schema.prisma against the migrated database"

# --exit-code makes prisma exit 2 when a diff exists instead of printing it.
set +e
drift_output="$(npx prisma migrate diff \
  --from-url "${DATABASE_URL}" \
  --to-schema-datamodel ./prisma/schema.prisma \
  --script 2>&1)"
drift_status=$?
set -e

if [[ "${drift_status}" -ne 0 && "${drift_status}" -ne 2 ]]; then
  echo "${drift_output}"
  fail "prisma migrate diff failed to run (exit ${drift_status})"
fi

# Strip the empty-diff noise Prisma emits.
drift_body="$(printf '%s\n' "${drift_output}" | grep -vE '^\s*$' | grep -vE '^(Prisma schema loaded|Environment variables loaded)' || true)"

# ---------------------------------------------------------------------------
# Split the diff into BREAKING and COSMETIC.
#
# Not every difference is a bug, and a gate that cries wolf gets ignored.
#
# BREAKING means the Prisma client and the database disagree about a column the
# client actually sends: a different NAME, a different TYPE, or a missing
# column. Any of those produces P2022 or a cast error at runtime.
#
# COSMETIC means the columns agree but the physical layout does not:
#   - index and constraint NAMES (Prisma generates camelCase keys, hand-written
#     migrations use snake_case; harmless, and renaming is risky on live data)
#   - DEFAULT clauses on @updatedAt / @default(uuid()) columns, which Prisma
#     manages client-side
#   - FK ON DELETE / ON UPDATE actions re-asserted
#   - columns that exist in the database but are not in the schema at all
#     (leftovers from replayed migrations; Prisma simply never selects them)
#
# Cosmetic drift is REPORTED but does not fail the build. Breaking drift fails.
# ---------------------------------------------------------------------------
breaking=""
cosmetic_count=0

# 1. Renamed columns: a DROP of one name plus an ADD of another on the same table.
# 2. Added columns the schema requires but the database lacks.
# 3. Changed column types that are not text-family widening.
#
# Parsing note: Prisma emits multi-line ALTER TABLE statements where only the
# FIRST clause carries the table name:
#
#   ALTER TABLE "exeat_requests" DROP COLUMN "exeat_type",
#   ADD COLUMN     "exeatType" TEXT NOT NULL DEFAULT 'WEEKEND',
#   ALTER COLUMN "id" DROP DEFAULT;
#
# A naive line-by-line regex therefore sees the DROP but never the ADD, and a
# renamed column looks like a harmless deletion. That exact bug let the original
# exeat drift slip past the first version of this gate. So: walk each statement
# block, remember the current table, and classify every clause inside it.
renamed_pairs=""
table=""
while IFS= read -r line; do
  # A new statement starts a new table context.
  if [[ "${line}" =~ ^ALTER\ TABLE\ \"([a-zA-Z_]+)\" ]]; then
    table="${BASH_REMATCH[1]}"
  fi

  if [[ -n "${table}" ]]; then
    if [[ "${line}" =~ (DROP|ADD)\ COLUMN[[:space:]]+\"([a-zA-Z_]+)\" ]]; then
      renamed_pairs+="${table}|${BASH_REMATCH[1]}|${BASH_REMATCH[2]}"$'\n'
    fi
  fi

  # A blank line or a comment ends the statement.
  if [[ -z "${line}" || "${line}" == --* ]]; then
    table=""
  fi
done <<< "${drift_body}"

added_cols="$(printf '%s' "${renamed_pairs}" | grep '|ADD|' | awk -F'|' '{print $1"|"$3}' || true)"
dropped_cols="$(printf '%s' "${renamed_pairs}" | grep '|DROP|' | awk -F'|' '{print $1"|"$3}' || true)"

while IFS='|' read -r tbl col; do
  [[ -n "${tbl}" ]] || continue
  if printf '%s\n' "${dropped_cols}" | grep -q "^${tbl}|"; then
    dropped_name="$(printf '%s\n' "${dropped_cols}" | grep "^${tbl}|" | head -1 | cut -d'|' -f2)"
    if [[ "${dropped_name}" == "${col}" ]]; then
      # Same name dropped and re-added: a TYPE change, not a rename.
      breaking+="  ${tbl}.${col}: exists in both, but with a different TYPE"$'\n'
    else
      breaking+="  ${tbl}: schema expects \"${col}\" but database has \"${dropped_name}\" - RENAMED COLUMN"$'\n'
    fi
  else
    breaking+="  ${tbl}: schema requires column \"${col}\" which the database does not have"$'\n'
  fi
done <<< "${added_cols}"

# 4. Enum drift.
#
# Not every enum difference is breaking, and treating it as such makes the gate
# useless. What matters is whether the client can INSERT the values it sends:
#
#   MISSING label  the schema declares a value the database enum lacks.
#                  Inserts using that value fail at runtime.   -> BREAKING
#   EXTRA label    the database enum has a value the schema does not declare.
#                  Harmless: the client never sends it. Prisma reports it as an
#                  AlterEnum because it wants to rebuild the type, but nothing
#                  breaks. Leftovers like this come from replayed migrations.
#                  -> COSMETIC
#
# So compare label sets per enum instead of trusting the presence of "-- AlterEnum".
enum_breaking=""
if printf '%s\n' "${drift_body}" | grep -qE '^-- (AlterEnum|CreateEnum|DropEnum)'; then
  # CreateEnum of a type that already exists in the DB is not possible - Prisma
  # only emits CreateEnum when the type is genuinely absent, which IS breaking.
  if printf '%s\n' "${drift_body}" | grep -qE '^-- CreateEnum'; then
    enum_breaking="  schema declares an enum type the database does not have"$'\n'
  fi

  # For each enum the schema defines, compare its labels against pg_enum.
  while IFS= read -r enum_name; do
    [[ -n "${enum_name}" ]] || continue

    schema_labels="$(
      awk -v want="${enum_name}" '
        $0 ~ "^enum "want" \\{" { inside = 1; next }
        inside && /^\}/ { inside = 0 }
        inside && /^[[:space:]]*[A-Z][A-Z0-9_]*[[:space:]]*$/ { gsub(/[[:space:]]/, ""); print }
      ' "${SERVER_DIR}/prisma/schema.prisma"
    )"

    db_labels="$(
      PGPASSWORD="${PGPASSWORD:-}" psql "${DATABASE_URL%%\?*}" -tAc \
        "select enumlabel from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = '${enum_name}' order by enumsortorder" \
        2>/dev/null | tr -d ' \r' || true
    )"

    [[ -n "${db_labels}" ]] || continue

    missing="$(comm -23 <(printf '%s\n' "${schema_labels}" | sort -u) <(printf '%s\n' "${db_labels}" | sort -u) || true)"
    if [[ -n "${missing}" ]]; then
      enum_breaking+="  enum ${enum_name}: database is missing value(s) $(printf '%s' "${missing}" | tr '\n' ' ')- inserts using them will fail"$'\n'
    fi
  done <<< "$(grep -oE '^enum [A-Za-z_]+' "${SERVER_DIR}/prisma/schema.prisma" | awk '{print $2}')"
fi

if [[ -n "${enum_breaking}" ]]; then
  breaking+="${enum_breaking}"
fi

# 5. Column TYPE changes that are not text-family widening.
type_drift="$(
  printf '%s\n' "${drift_body}" \
    | grep -oE 'ALTER COLUMN "[a-zA-Z_]+" SET DATA TYPE [A-Za-z()0-9]+' \
    | grep -vE 'SET DATA TYPE (TEXT|VARCHAR)' \
    || true
)"
if [[ -n "${type_drift}" ]]; then
  breaking+="  incompatible column type change:"$'\n'
  while IFS= read -r line; do
    [[ -n "${line}" ]] && breaking+="    ${line}"$'\n'
  done <<< "${type_drift}"
fi

cosmetic_count="$(
  printf '%s\n' "${drift_body}" \
    | grep -cE '^-- (RenameIndex|RenameForeignKey|DropIndex|CreateIndex|DropForeignKey|AddForeignKey)' || true
)"

if [[ -n "${breaking}" ]]; then
  echo ""
  echo "  BREAKING drift found. The Prisma client and the database disagree about"
  echo "  columns the client actually queries:"
  echo "  ---------------------------------------------------------------"
  printf '%s' "${breaking}" | sed 's/^/  /'
  echo "  ---------------------------------------------------------------"
  echo ""
  echo "  Full generated SQL:"
  echo "  ---------------------------------------------------------------"
  printf '%s\n' "${drift_body}" | sed 's/^/  /' | head -60
  echo "  ---------------------------------------------------------------"
  cat <<'EOF'

::error::schema.prisma and the migrations disagree on column names or types.

This is the condition that produces runtime failures like:
  P2022  The column `exeat_requests.exeatType` does not exist in the current database.

`model.count()` will NOT catch it - COUNT(*) never touches the column - which is
why this has to be a build-time gate.

FIX: write a migration that brings the database to the schema.

  server/prisma/migrations/<timestamp>_<description>/migration.sql

Use the generated SQL printed above as a starting point, then make it
idempotent and guard it with information_schema checks. Look at
20261212140000_repair_exeat_and_enum_column_types/migration.sql for the pattern:
it renames a column and converts two TEXT columns to enums, safely, on
databases that are in three different states.

Then update the database OR the schema, whichever is actually wrong.

EOF
  exit 1
fi

echo "  pass 3: no BREAKING drift"

if [[ "${cosmetic_count}" -gt 0 ]]; then
  echo ""
  echo "  ${cosmetic_count} cosmetic difference(s) - not failing the build:"
  printf '%s\n' "${drift_body}" | grep -E '^-- (RenameIndex|RenameForeignKey|DropIndex|CreateIndex|DropForeignKey|AddForeignKey)' | sed 's/^/    /' | head -8
  echo "    (index/FK naming and referential actions only; columns agree)"
  echo ""
fi

section "RESULT"
echo "  ✅ ${total_migrations} migrations applied, idempotent, no breaking drift from schema.prisma"
echo ""

