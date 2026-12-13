# Branch Merge Queue

> The 35 branches that carry work `main` does not have. Everything else — 88
> branches — is MERGED or SUPERSEDED and is archived + deleted by
> `node scripts/branch-hygiene.mjs --apply`.
>
> Last triaged: 2026-12-13, against `main` @ `f9033d48`.

## Why this exists

`main` had drifted 254 commits ahead of the driver branch before we merged it.
Every day a branch sits unmerged, the conflict surface grows, and the eventual
merge stops being a merge and becomes a rewrite. The goal is to drain this list
until `branch-hygiene.mjs` reports zero UNIQUE branches, so branch cleanup
becomes a no-op you can run on a schedule.

## How to work this list

1. **Merge in tier order.** Tier 1 branches are small and current; merging them
   first keeps the later, older branches from re-conflicting on the same files.
2. **One PR per branch.** Never batch unrelated branches into one PR — a failed
   check then blocks work that was fine.
3. **Rebase onto `main` before opening the PR**, not after CI goes red. An old
   branch with 200 commits behind will conflict during the merge commit and you
   will be resolving files nobody has looked at in months.
4. **Delete the branch when the PR merges.** `delete_branch_on_merge` is on, so
   GitHub does it for you. If a branch was merged by a different route, run
   `node scripts/branch-hygiene.mjs --apply` to sweep it up.
5. **If a branch turns out to be dead**, do not leave it. Archive it explicitly:
   `node scripts/branch-hygiene.mjs --apply --include-unique` tags it
   `archive/<name>` before deleting, so it stays recoverable.

## Tier 1 — merge now (small, current, low risk)

These are one or two commits, recently touched, and each is a self-contained fix.

| Branch | What it does | Notes |
|---|---|---|
| `fix/env-file-permissions-deploy-user` | Stop rewriting school env files as `0600` | **Merge first.** This is the fix that stopped "fixed" schools from re-breaking; `configure-school-aws-env.sh` and `provision-school.yml` both forced `0600`. |
| `chore/audit-deploy-preflight` | Read-only preflight audit for all-schools deploys | Pairs with the above. |
| `fix/park-broken-school-envs` | Park the five schools whose env files abort the deploy | Only correct once the `0644` fix is in. |
| `chore/re-enable-env-recovered-schools` | Re-enable demo, gamachu, memu | Depends on the two above. |
| `chore/remove-unprovisioned-schools` | Drop the two never-provisioned schools from the manifest | |
| `fix/manifest-disable-gamachu-deploy` | Disable gamachu until its encryption key is sorted | Superseded by `re-enable-env-recovered-schools` if that lands first — check before merging both. |
| `fix/manifest-disable-malkagalla-deploy` | Same for malkagalla | We deleted malkagalla. Confirm the manifest still lists it before merging. |
| `chore/add-bluefalcon-to-manifest` | Add bluefalcon to `instances.manifest.json` | |
| `fix/boarding-transport-fk-migrations` | Unblock boarding/transport migrations on drift | **Check against the driver merge first** — that PR rewrites the same transport migrations. |
| `fix/class-stream-placement-guard` | Surface fallback context, block name/stream mismatch | |
| `fix/fee-rollover` | Year rollover copies every grade, not just the selected one | Finance correctness bug. Worth prioritising. |
| `fix/bulk-class-code-collision` | Allocate unique codes inside the bulk-create transaction | |
| `fix/year-setup-save-guidance` | Explain disabled save, prefill new year dates | |
| `fix-console-application-event-order` | Preserve application event insertion order | |
| `codex/no-jq-container` | Avoid `jq` in the backend migration container | Two commits behind it are on another branch — verify it is not duplicating `fix-all-school-sh-migration`. |
| `codex/learner-report-dates` | Add term dates to learner report | |

## Tier 2 — merge after review (medium, needs a look)

| Branch | Ahead | Behind | Why it needs review |
|---|---|---|---|
| `fix/seed-tsconfig-in-image` | 16 | 40 | Contains all of `feat/audit-fixes` plus the tsconfig fix. **Merge `feat/audit-fixes` first, then rebase this down to its one real commit.** |
| `feat/audit-fixes` | 15 | 40 | KICD curriculum catalogue + curriculum-driven formative assessment. Large; needs a real read. |
| `feat/unified-notification-trigger-layer` | 6 | 115 | Inbox redesign + clock-in IP fix. Touches `user_notifications`, which the drift-fix migration just converted to an enum. |
| `feat/wendy-ollama-network` | 6 | 49 | WhatsApp logout + shared AI network. See the Ollama notes in project memory before merging. |
| `feat/parent-whatsapp-baileys` | 2 | 56 | Makes Baileys the only transport. **Note: the fleet's WhatsApp is currently unpaired — do not pair it as part of this.** |
| `feat/parent-whatsapp-one-tap` | 1 | 55 | Same feature as above, earlier cut. Likely superseded — compare before merging both. |
| `feat/headteacher-whatsapp-access` | 1 | 48 | |
| `feat/promotion-workflow-guidance` | 2 | 47 | |
| `codex/presence-navigation` | 11 | 608 | Only 4 files differ, but 608 behind. Rebase is likely to be painful; check whether the navigation regroup is still wanted after the sidebar changes in `main`. |
| `codex/deploy-console-runtime-fix` | 10 | 271 | Console runtime + audit loading. |

## Tier 3 — decide, don't merge blindly (finance / transport / provisioning)

These touch money or provisioning and predate significant changes on `main`.
Read the diff against `main` before opening a PR — several may already be
partly in `main` through a different route.

| Branch | Ahead | Behind | Concern |
|---|---|---|---|
| `feat/daraja-connector` | 1 | 109 | Admission-number matching, full STK. `main`'s Daraja flow has changed since. |
| `feat/refund-workflow` | 1 | 108 | Refund approval + bank reconciliation. `Learner.refunds` now exists in the schema. |
| `feat/overpayment-charges-provider` | 1 | 110 | Overpayment credit system. |
| `fix/mpesa-safety-fixes` | 1 | 111 | Callback verification. **Safety-critical — check whether `main` already has this.** |
| `feat/merge-results-performance` | 2 | 120 | |
| `codex/fix-school-provisioning-followup` | 1 | 78 | |
| `codex/fix-provision-school-record-sql` | 2 | 79 | Two commits behind the above. |
| `codex/retry-school-certificate-issuance` | 2 | 77 | |
| `codex/fix-console-applications-role-access` | 1 | 81 | |
| `codex/school-detail-operations` | 1 | 66 | |
| `codex/approved-install-action` | 2 | 67 | |
| `codex/applications-filter-polish` | 2 | 70 | |

## Tier 4 — likely dead, archive

| Branch | Why |
|---|---|
| `codex/ibse-driver-source-truth` | **Fully contained in `codex/driver-live-location`** — verified with `git merge-base --is-ancestor`. Dies when the driver PR merges. |
| `codex/ibse-deploy-demo-rollout` | Deploy-workflow churn from the rollout, 72 days old. `main`'s workflows have moved on. |
| `codex/subject-teacher-dashboard` | 247 behind, one commit. |
| `codex/multi-class-teachers` | 254 behind. |
| `codex/all-school-db-health-audit` | 254 behind; superseded by `scripts/fleet-status.mjs`. |
| `codex/fix-school-db-audit-runner` | 252 behind, same story. |
| `codex/fix-all-school-sh-migration` | Same `jq` fix as `codex/no-jq-container`. |
| `codex/teacher-homework-actions`, `codex/require-class-for-teacher-diary`, `codex/class-scoped-diary-notes` | 63–65 behind, teacher-diary work that `feat/unified-notification-trigger-layer` also touches. Pick one. |
| `b9a8684e` (unnamed ref) | A raw SHA used as a branch name. Archive it. |
| `Kiro14bot/kiro14bot-school-registration-package-selection`, `Kiro14bot/kiro14bot-starter-fee-entitlements` | **0 commits ahead** — empty. Delete outright. |

## Open question: IBSE's eight orphan migrations

IBSE's database has 8 migrations that exist nowhere in `main`. Before draining
this queue we need to decide one of:

- **adopt** them into `main` (they are real schema changes someone made on the host), or
- **drop** them (they were experiments on a test tenant), or
- **freeze** IBSE and treat it as a pinned exception.

Until that is decided, IBSE cannot be redeployed from `main` without either
losing those migrations or hitting `P3009`. See `docs/DEPLOY-RUNBOOK.md`.

## Checking progress

```bash
node scripts/branch-hygiene.mjs          # dry run: what is MERGED / SUPERSEDED / UNIQUE
node scripts/fleet-status.mjs            # SHA per school vs origin/main, health, migrations
```

When `branch-hygiene.mjs` reports `UNIQUE : 0`, this queue is done.
