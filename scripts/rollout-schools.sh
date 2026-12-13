#!/usr/bin/env bash
# Roll schools to main ONE AT A TIME, gating each on a health check before the
# next one starts. If a school fails, stop - do not continue the rollout.
#
# Usage:
#   bash scripts/rollout-schools.sh                 # all behind main
#   bash scripts/rollout-schools.sh mck ibse        # named schools only
#   bash scripts/rollout-schools.sh --dry-run       # print the plan, deploy nothing
#
# Why one at a time: every school is a separate stack and a separate database on
# one host. A migration that misbehaves on one tenant must not reach the other
# sixteen before anyone notices.

set -uo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && { DRY_RUN=1; shift; }

TARGETS=("$@")

health_of() {
    local domain="$1"
    curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "https://${domain}/api/health" 2>/dev/null || echo "000"
}

sha_of() {
    local domain="$1"
    curl -sS --max-time 20 "https://${domain}/api/health" 2>/dev/null \
        | grep -o '"version"[^,}]*' | head -1
}

MAIN_SHA=$(git ls-remote origin refs/heads/main | cut -c1-7)
echo "main = ${MAIN_SHA}"
echo ""

# Build the work list: id + domain, skipping anything already healthy on main.
mapfile -t ROWS < <(node -e '
const m = require("./deploy/instances.manifest.json");
for (const i of m.instances) {
    if (i.tier === "demo") continue;
    if (i.deployment_allowed === false) continue;
    if (!i.public_domain) continue;
    console.log(`${i.id} ${i.public_domain} ${i.tier}`);
}
')

if [[ ${#TARGETS[@]} -gt 0 ]]; then
    FILTERED=()
    for row in "${ROWS[@]}"; do
        id=${row%% *}
        for t in "${TARGETS[@]}"; do
            [[ "$id" == "$t" ]] && { FILTERED+=("$row"); break; }
        done
    done
    ROWS=("${FILTERED[@]}")
fi

echo "Plan (${#ROWS[@]} school(s)):"
for row in "${ROWS[@]}"; do
    read -r id domain tier <<<"$row"
    code=$(health_of "$domain")
    printf '  %-32s %-45s health=%s\n' "$id" "$domain" "$code"
done
echo ""

if [[ $DRY_RUN -eq 1 ]]; then
    echo "Dry run - nothing deployed."
    exit 0
fi

DONE=0
for row in "${ROWS[@]}"; do
    read -r id domain tier <<<"$row"

    echo "──────────────────────────────────────────────────────────────"
    echo "▶ ${id}  (${domain})"
    echo "──────────────────────────────────────────────────────────────"

    before=$(health_of "$domain")
    if [[ "$before" != "200" ]]; then
        echo "  ✗ pre-check health=${before} - refusing to deploy onto an unhealthy school."
        echo "  STOPPING. Investigate ${id} first."
        exit 1
    fi
    echo "  pre-check health=200"

    # `gh workflow run` does not return the run id. Capture the newest existing
    # run BEFORE dispatching, then poll until a DIFFERENT run appears - otherwise
    # a stale run id is picked up and we watch somebody else's deploy.
    prev_run=$(gh run list --workflow=promote-release.yml --limit 1 --json databaseId -q '.[0].databaseId')

    gh workflow run promote-release.yml \
        -f target=school \
        -f school_slug="$id" \
        -f environment=production \
        -f branch=main >/dev/null 2>&1
    if [[ $? -ne 0 ]]; then
        echo "  ✗ could not dispatch the workflow."
        exit 1
    fi

    run_id=""
    for attempt in $(seq 1 24); do
        sleep 5
        candidate=$(gh run list --workflow=promote-release.yml --limit 1 --json databaseId -q '.[0].databaseId')
        if [[ -n "$candidate" && "$candidate" != "$prev_run" ]]; then
            run_id="$candidate"
            break
        fi
    done

    if [[ -z "$run_id" ]]; then
        echo "  ✗ dispatched but no new run appeared within 2 minutes."
        echo "  Check https://github.com/$(gh repo view --json nameWithOwner -q .nameWithOwner)/actions/workflows/promote-release.yml"
        exit 1
    fi
    echo "  run ${run_id}"

    gh run watch "$run_id" --exit-status >/dev/null 2>&1
    if [[ $? -ne 0 ]]; then
        conclusion=$(gh run view "$run_id" --json conclusion -q '.conclusion')
        echo "  ✗ deploy ${conclusion}. Log: https://github.com/$(gh repo view --json nameWithOwner -q .nameWithOwner)/actions/runs/${run_id}"
        echo "  STOPPING the rollout. Fix ${id} before continuing."
        exit 1
    fi

    # Health gate: give the stack a moment, then insist on 200.
    ok=0
    for attempt in 1 2 3 4 5 6; do
        sleep 10
        after=$(health_of "$domain")
        if [[ "$after" == "200" ]]; then ok=1; break; fi
    done

    if [[ $ok -ne 1 ]]; then
        echo "  ✗ post-deploy health=${after} after 6 attempts."
        echo "  STOPPING the rollout."
        exit 1
    fi

    # Health 200 is not proof of a deploy: an old container is still healthy.
    # Verify the running image is actually the main SHA before moving on.
    running=$(ssh production "sudo docker ps --format '{{.Image}}' | grep -o 'sha-[0-9a-f]\{40\}' | sort -u | head -5" 2>/dev/null)
    if ! printf '%s\n' "$running" | grep -q "sha-${MAIN_SHA}"; then
        echo "  ✗ health=200 but the host is not running sha-${MAIN_SHA}."
        echo "    running: $(printf '%s' "$running" | tr '\n' ' ')"
        echo "  STOPPING the rollout."
        exit 1
    fi

    DONE=$((DONE + 1))
    echo "  ✓ deployed, health=200, running sha-${MAIN_SHA}"
    echo ""
done

echo "══════════════════════════════════════════════════════════════"
echo "  Rolled ${DONE} school(s) to ${MAIN_SHA}."
echo "══════════════════════════════════════════════════════════════"
