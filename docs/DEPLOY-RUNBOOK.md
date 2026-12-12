# Deployment runbook

The single correct path, what each check means, and how to recover when something fails.

Read [DEPLOYMENT.md](./DEPLOYMENT.md) for the deployment model and the instance manifest. This page is the operational checklist.

---

## 1. The only correct deploy path

```
branch  →  PR  →  CI green  →  merge to main  →  Publish Docker Images succeeds  →  Deploy Schools (branch=main)
```

Nothing else is supported. In particular:

- **Never deploy a feature branch to `production`.** The validator rejects it, and it is rejected because it leaves `main` behind whatever is actually running. The next deploy from `main` then silently rolls the school backwards.
- **Never deploy a SHA whose images have not been built.** The workflow now fails early and tells you so.
- **Never run `deploy-release.sh` by hand on the host for a routine release.** Use the workflow. Hand-runs skip the backup ordering and the health check.

### Step by step

```bash
# 1. Work on a branch, open a PR
git switch -c fix/short-description
# ... commit ...
git push -u origin fix/short-description
gh pr create --fill

# 2. Wait for CI. All of it must pass, including 'Check migration drift'.
gh pr checks --watch

# 3. Merge (squash is fine - the deploy only cares about the resulting main commit)
gh pr merge --squash --delete-branch

# 4. Wait for the image build for THAT commit
git fetch origin main
SHA="$(git rev-parse origin/main)"
gh run list --workflow=docker-publish.yml --limit 5   # wait until SHA appears and succeeds

# 5. Deploy one school
gh workflow run promote-release.yml \
  -f target=school \
  -f school_slug=<slug> \
  -f environment=production \
  -f branch=main

# 6. Confirm the fleet
node scripts/fleet-status.mjs
```

Deploy **one school at a time**, confirm health, then continue. A fleet-wide deploy makes a bad release into a bad fleet.

---

## 2. What CI checks, and what to do when one fails

### `Check migration drift and idempotency`

Runs `scripts/ci/check-migration-drift.sh`. It has three passes.

| Pass | What it proves | Failure means |
|------|----------------|---------------|
| 1. Build from scratch | Every migration applies cleanly, in order, to an empty database | A migration is broken or out of order. Read the SQL error: it names the statement. |
| 2. Replay new migrations | Migrations **added by this change** are idempotent | Your new migration cannot be re-run. Add guards (`IF NOT EXISTS`, `DO` blocks). |
| 3. Diff vs `schema.prisma` | The database a fresh build produces matches the Prisma schema | Your `schema.prisma` change has no migration, or the migration does not do what the schema says. |

Pass 2 only replays migrations **added in this change**. Historic migrations are exempt — `CREATE TYPE` can never be made idempotent, and demanding it would mean rewriting years of applied history.

**Reproduce locally:**

```bash
export DATABASE_URL="postgresql://postgres:postgres@localhost:5432/drift_check?schema=public"
export DIRECT_URL="$DATABASE_URL"
export BASE_REF="origin/main"
bash scripts/ci/check-migration-drift.sh
```

You need both `DATABASE_URL` and `DIRECT_URL`. Exporting only one makes `prisma migrate deploy` fail silently, and the gate then reports drift against an empty database — a false positive that looks alarming and means nothing.

### Reading drift output

Drift is split into two classes on purpose.

- **BREAKING** — fails the build. A missing table, a missing column, a column that exists under a different name, a column with the wrong type, a missing enum label. Any of these will crash the app at runtime with `P2022` or `42703`.
- **COSMETIC** — reported, does not fail. Index and FK renames, `@updatedAt` defaults, referential-action differences, and columns present in the database but absent from `schema.prisma`.

Cosmetic drift is still worth reading. A column in the database that `schema.prisma` does not know about is usually a leftover from a reverted change.

Two specific traps the gate handles, which are worth knowing because they caused real production bugs:

- **A renamed column.** If `schema.prisma` says `exeatType` and the database has `exeat_type`, the gate reports `schema expects exeatType but database has exeat_type - RENAMED COLUMN`. This is exactly the bug commit `791f7883` introduced by renaming a field with no migration.
- **A same-name DROP + ADD.** Reported as *"exists in both, but with a different TYPE"*, not as a rename. `ALTER INDEX IF EXISTS a RENAME TO b` guards only the source, never the target.

### `Build` / `Lint` / tests

Ordinary. If a test fails, fix the test or the code; do not merge around it.

---

## 3. What the deploy workflow does, and what each failure means

The deploy job runs cheap, safe checks first. **Nothing on the server changes until `Deploy selected target`.** So if an earlier step fails, the host was never touched.

| Step | Failure means | Action |
|------|---------------|--------|
| `Validate deployment target` | Unknown/inactive slug, environment mismatch, or `production` with a non-`main` branch | Fix the inputs. Nothing was deployed. |
| `Validate container images exist` | The `sha-<commit>` images have not been built | Wait for **Publish Docker Images** on that SHA, then re-run. If the build *failed*, read the failure — do not deploy an older image to get past it. |
| `Check whether main has moved past this image` | **Not a failure.** A warning that you are deploying a commit behind `main` | Confirm it is deliberate. The next `main` deploy will move the school forward again. |
| `Upload deploy assets` | Could not `scp` the manifest and `deploy-release.sh` to the host | Check SSH secrets and host disk. Nothing was deployed. |
| `Deploy selected target` | The release ran and something went wrong **on the server** | Read the server-side error. **A database backup was taken first**, under `/srv/zawadi/backups/<school>/`. Do not re-run blindly. |

### Error signatures you will actually see

| Signature | Meaning | Fix |
|-----------|---------|-----|
| `P3009` | A migration failed earlier and was never resolved. Prisma now refuses to run any later migration. | Set `rolled_back_at` on the unfinished `_prisma_migrations` row, then re-run a corrected **idempotent** migration. |
| `P2022` | The Prisma client expects a column the database does not have. | Schema drift that CI should have caught. Run the drift gate locally. |
| `42703` | A migration referenced a column that does not exist. | Fix the migration. Guard FKs by *definition*, not `conname` — Prisma names them `<table>_<column>_fkey`, so a hand-written `<table>_<col>_fk` guard silently re-adds an existing FK. |
| `ENCRYPTION_KEY ... 64 hexadecimal` | The school env file is not readable by the `deploy` user. | `chmod 644 root:root` the env file. `deploy-release.sh` runs as `deploy`; a `600` file makes preflight read an empty key. |
| `manifest unknown` | The image tag does not exist in the registry. | Same as *Validate container images exist* — the build has not finished. |
| `No space left on device` | Host disk. | `docker builder prune -af` and `docker rmi` stale `sha-*` images. **Never** `docker image prune -a` — in-use untagged images look dangling and get removed. |

---

## 4. Branch rules

### Naming

| Prefix | Use |
|--------|-----|
| `feat/` | New capability |
| `fix/` | Bug fix |
| `chore/` | Tooling, CI, dependencies |
| `docs/` | Documentation only |

One concern per branch. A branch that touches CI, the schema, and the UI cannot be reviewed or reverted as a unit.

### Merging

- **Merge through a PR.** `main` is protected by a **repository ruleset**, not classic branch protection. Classic protection is deliberately disabled on this repo, so `GET /branches/main/protection` returns 404 — that is expected and does **not** mean the branch is unprotected. Check the ruleset instead:

  ```bash
  gh api repos/:owner/:repo/rulesets
  gh api repos/:owner/:repo/rulesets/26261907 --jq '.rules[].type'
  ```

  The live ruleset enforces:

  | Rule | Effect |
  |------|--------|
  | `non_fast_forward` | **No force-push.** History cannot be rewritten. |
  | `deletion` | `main` cannot be deleted. |
  | `pull_request` | Changes must arrive through a PR. |
  | `required_status_checks` | `frontend`, `backend`, `migrations`, `console-tests`, `plan-status` must pass. |

  **Only require checks that run on every PR.** Two quality gates (`Migration, service and UI contract`, `Durable delivery audit and UI contract`) are path-filtered — they only start when a PR touches specific files. A required check that never starts stays *pending forever*, so requiring them would make every docs-only PR permanently unmergeable. They still run and still fail loudly when their paths are touched; they are just not merge-blocking.

  The authoritative copy is `scripts/ci/main-ruleset.json`. Apply it with:

  ```bash
  gh api -X PUT repos/:owner/:repo/rulesets/26261907 --input scripts/ci/main-ruleset.json
  ```

- **Do not leave work stranded on a branch.** Unmerged branches rot: they drift from `main`, and their migrations stop applying in order. If a branch is worth keeping, merge it.
- **Delete the branch after merge.** `delete_branch_on_merge` is on, so this happens automatically.

### Cleaning up branches

```bash
node scripts/branch-hygiene.mjs            # read-only report, the default
node scripts/branch-hygiene.mjs --apply    # archive then delete the safe ones
node scripts/branch-hygiene.mjs --restore <name>   # bring one back
```

It sorts every remote branch into three buckets:

- **MERGED** — already an ancestor of `main`. Safe to delete.
- **SUPERSEDED** — not an ancestor, but contains no content `main` lacks (cherry-picked or squash-merged work). Safe to delete.
- **UNIQUE** — contains work `main` does not have. **These need review, not deletion.**

`--apply` tags `archive/<branch>` **before** deleting the branch, so the branch is never the only copy of anything. The tag is pushed first; if the push fails, the delete does not happen.

---

## 5. Fleet visibility

```bash
node scripts/fleet-status.mjs                  # whole fleet
node scripts/fleet-status.mjs --school <slug>  # one school
```

Reports, per school: deployed SHA vs `origin/main`, `/api/health`, applied and blocked migration counts, and the env-file permission mode. It flags **migration-count outliers** against the fleet mode — a school with more migrations than everyone else is running schema that `main` does not have, which means it was deployed from a branch that was never merged.

Trust `df` over `du` on this host. The containerd image store and nested overlay mounts make `du` double-count badly.

---

## 6. Recovery

### A school is unhealthy after a deploy

1. Read the workflow's *Deploy selected target* log. The error is server-side and it is specific.
2. If it is a migration error, the database backup is at `/srv/zawadi/backups/<school>/<timestamp>/`. Restore **only** after understanding what the migration did.
3. If it is a config error (env file, encryption key), fix the file and re-run the workflow. No data changed.

### A deploy rolled a school backwards

That happens when a branch was deployed to production and `main` was never updated. Fix forward: merge the branch to `main`, wait for the image build, then deploy `branch=main`.

### A migration is stuck (`P3009`)

```sql
-- on the affected school's database
SELECT migration_name, started_at, finished_at, rolled_back_at
FROM _prisma_migrations
WHERE finished_at IS NULL AND rolled_back_at IS NULL;
```

Set `rolled_back_at = now()` on the stuck row, then re-run the corrected migration. Make it **idempotent** — it will re-execute statements that may have already partly succeeded.

### You need an old branch back

```bash
git fetch origin 'refs/tags/archive/*:refs/tags/archive/*'
git switch -c <name> archive/<name>
git push -u origin <name>
```

---

## 7. Non-obvious facts that cause real incidents

- **`deploy-release.sh` runs on the host**, at `/srv/zawadi/apps/deploy/deploy-release.sh` — not from the checkout. It is refreshed by `scripts/ci/sync-deploy-assets.sh`. If you edit the script and the change has no effect, the sync step did not run.
- **`instances.manifest.json` is the only deploy registry.** Discovery is disabled. A running stack that is missing from the manifest has no slug and cannot be deployed.
- **`apps/` must never be committed** (9,465 Flutter files). Use `git add -A -- . ':!apps'`.
- **School env files must be `644 root:root`.** `deploy-release.sh` runs as `deploy`; a `600` file makes preflight read an empty `ENCRYPTION_KEY` and abort.
- **`main` and `kind: main` stacks use the root `docker-compose.yml`**, not `deploy/docker-compose.stack.yml`. Edit **both** compose files or a deploy will silently change nothing.
- **`model.count()` proves nothing.** It emits `COUNT(*)` and passes on a broken schema. Probe with `findMany({take: 1})`; `P2022` names the missing column.
- **`git fetch origin main` before trusting `git show origin/main:…`.** A stale ref after a merge reports pre-merge content.
