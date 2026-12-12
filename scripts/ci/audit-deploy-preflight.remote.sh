#!/usr/bin/env bash
# Read-only preflight audit for the all_schools batch deploy.
#
# deploy-release.sh validates every selected school BEFORE any backup,
# migration or restart, and calls fail() on the first problem. That is the
# right ordering (no partial rollout), but it means one misconfigured school
# blocks the whole batch and you only ever discover them one per run.
#
# This script runs the same checks across every school up front and prints a
# table, so all the broken env files can be repaired in a single pass.
#
# It only READS. It never writes to an env file, never starts a container,
# and never touches a database.
set -euo pipefail

MANIFEST="${MANIFEST:-/srv/zawadi/apps/deploy/instances.manifest.json}"
MAIN_DIR="${MAIN_DIR:-/srv/zawadi/apps/zawadijrn}"

[[ -f "$MANIFEST" ]] || { echo "Missing manifest: $MANIFEST" >&2; exit 2; }

read_env_value() {
  local file="$1" key="$2"
  grep -E "^${key}=" "$file" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '\r' || true
}

printf '%-32s %-6s %-6s %-8s %-8s %s\n' INSTANCE TIER ENVFILE ENCKEY BIOKEY STATUS
printf '%.0s-' {1..100}; printf '\n'

broken=0
total=0

while IFS= read -r row; do
  id="$(jq -r '.id' <<<"$row")"
  tier="$(jq -r '.tier // "?"' <<<"$row")"
  kind="$(jq -r '.kind // "stack"' <<<"$row")"
  total=$((total + 1))

  if [[ "$kind" == "main" ]]; then
    env_file="${MAIN_DIR}/.env"
  else
    env_file="$(jq -r '.env_file // empty' <<<"$row")"
  fi

  if [[ -z "$env_file" ]]; then
    printf '%-32s %-6s %-6s %-8s %-8s %s\n' "$id" "$tier" "none" "-" "-" "NO_ENV_PATH"
    broken=$((broken + 1)); continue
  fi
  if [[ ! -f "$env_file" ]]; then
    printf '%-32s %-6s %-6s %-8s %-8s %s\n' "$id" "$tier" "MISSING" "-" "-" "NO_ENV_FILE"
    broken=$((broken + 1)); continue
  fi

  enc="$(read_env_value "$env_file" ENCRYPTION_KEY)"
  bio="$(read_env_value "$env_file" BIOMETRIC_ENCRYPTION_KEY)"

  if [[ "$enc" =~ ^[0-9A-Fa-f]{64}$ ]]; then enc_state="ok"; else enc_state="BAD(${#enc})"; fi
  if [[ -z "$bio" ]]; then bio_state="absent"; elif [[ "$bio" =~ ^[0-9A-Fa-f]{64}$ ]]; then bio_state="ok"; else bio_state="BAD(${#bio})"; fi

  status="OK"
  [[ "$enc_state" == ok* ]] || status="ENCRYPTION_KEY"
  printf '%-32s %-6s %-6s %-8s %-8s %s\n' "$id" "$tier" "ok" "$enc_state" "$bio_state" "$status"
  [[ "$status" == "OK" ]] || broken=$((broken + 1))
done < <(jq -c '.instances[] | select(.tier == "production" or .tier == "demo")' "$MANIFEST")

printf '%.0s-' {1..100}; printf '\n'
echo "total=$total broken=$broken"

# Unregistered stacks: containers running on the host with no manifest entry.
# The all_schools resolver picks these up via discovery, so they WILL be
# deployed even though nobody declared them.
echo
echo "Unregistered running stacks (would be picked up by discovery):"
manifest_projects="$(jq -r '.instances[] | .compose_project // empty' "$MANIFEST" | sort -u)"
found_any=0
while IFS= read -r project; do
  [[ -n "$project" ]] || continue
  if ! grep -Fxq "$project" <<<"$manifest_projects"; then
    echo "  - $project"
    found_any=1
  fi
done < <(sudo docker ps --filter 'label=com.docker.compose.service=backend' --format '{{.Label "com.docker.compose.project"}}' | sort -u)
[[ "$found_any" -eq 1 ]] || echo "  (none)"
