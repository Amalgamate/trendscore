# SCOPE 3 — De-Zawadi (Infrastructure Naming)

**Goal:** remove the legacy `zawadi` name from the product surface and the deploy tooling, **without touching the real school that is called Zawadi**.

**This is NOT a rename.** It is a careful untangling of two things that currently share one word.

**Prerequisite:** read `00-LOCAL-DEV-AND-DEPLOY-CONTRACT.md`. This scope needs the same dual-brand local setup to verify.

---

## 0. The finding that governs everything

`zawadi` currently means **two completely different things**, and they are mixed in the same files:

| Meaning | Example | Status |
|---|---|---|
| **A. Legacy product name** — what the software was called before "TrendScore" | `zawadi-frontend` image, `zawadi-backend` container, `zawadi_sms` database, `/srv/zawadi/apps`, `ZAWADI SMS — UNIFIED ENVIRONMENT` | **Rename this** |
| **B. A real school, a paying customer** | `zawadi.trendscore.co.ke`, instance `jrn`, label `JRN — Zawadi`, `Zawadi Junior` | **NEVER rename this** |

> **Renaming B would take a live school offline.** Its domain, its branding, its PDF letterhead, and its parent portal all say Zawadi. That is correct — it is the school's name, not the product's.

**Every change in this scope must be classified as A or B before it is made.** If you cannot tell, stop and ask.

---

## 1. The classification table

Work through this. Do not batch-edit.

### A — Product name. Rename.

| Token | Where | Occurrences | Becomes |
|---|---|---|---|
| `zawadi-frontend` | `docker-compose.yml`, `deploy/instances.manifest.json`, `.github/workflows/docker-publish.yml:17`, `platform-console/server.js:100` | 14 | `trendscore-frontend` |
| `zawadi-backend` | same set, `docker-publish.yml:18`, `deploy-release.sh:1120` | 20 | `trendscore-backend` |
| `zawadi-console` | `docker-publish.yml:19`, `deploy-release.sh:1166-1254`, `platform-console/server.js:101` | 15 | `trendscore-console` |
| `zawadi-db` / `zawadi-redis` | `docker-compose.yml` container names | 6 | `trendscore-db` / `trendscore-redis` |
| `zawadi-network` | `docker-compose.yml` | 6 | `trendscore-network` |
| `zawadi_sms` | `server/.env`, `docker-compose.yml:11`, `deploy-release.sh:677` | 9 | **`trendscore`** — see §3, this is the dangerous one |
| `/srv/zawadi/` | `deploy-release.sh`, `platform-console/server.js:53,87-97`, `scripts/provision-instance.sh`, `.github/workflows/*` | 40+ | `/srv/trendscore/` — see §4, **staged** |
| `ZAWADI SMS — UNIFIED ENVIRONMENT CONFIGURATION` | `.env.example:2`, `server/.env.example:2` | 2 | `TRENDSCORE — UNIFIED ENVIRONMENT CONFIGURATION` |
| `MOBILESASA_SENDER_ID=ZAWADI` | `server/.env.example:105` | 1 | `TRENDSCORE` (example only — real value is per-school) |
| `com.zawadi.service` docker labels | `deploy-release.sh:1179,1208,1235` | 3 | `com.trendscore.service` |
| `zawadi-lifecycle-primary-` | lifecycle rule prefix | 1 | `trendscore-lifecycle-primary-` |
| `zawadi-cron` | cron container | 1 | `trendscore-cron` |
| `ghcr.io/amalgamate/zawadi-*` | image registry paths | 3 | `ghcr.io/amalgamate/trendscore-*` |
| `ZAWADI_ALIASES` in `enable-school-module.ts` | CLI convenience alias | 1 | keep but rename to `JRN_ALIASES` (it targets school B, not product A) |
| `trends-core-control-panel` | `platform-console/package.json` name | 1 | `trendscore-console` |

### B — The school. **Do not touch.**

| Token | Where | Why it stays |
|---|---|---|
| `zawadi.trendscore.co.ke` | manifest `public_domain` for `jrn` | The school's live domain. Changing it breaks parent bookmarks, PWA installs, and TLS |
| instance id `jrn` | manifest | Stable identifier referenced by CI workflows and the console |
| `compose_project: "zawadijrn"` | manifest, `platform-console/server.js:176,184,307,327` | Docker project name — renaming orphans the volume (§3) |
| `label: "JRN — Zawadi"` | manifest | Human label for a real school |
| `aliases: ["zawadi-junior","zawadi-jrn","zawadijrn"]` | manifest | Backwards-compatible CI inputs |
| `ZAWADI_ALIASES` matching `school.name.includes('zawadi')` | `enable-school-module.ts:45` | Resolves the real school record |
| `buildInstalledAppName('Zawadi Junior Academy')` → `Zawadi School` | `pwa.util.ts` | The school's own PWA name — correct behaviour |
| `Zawadi Junior School` in `aiConversationMemory.spec.ts` | test fixture | Realistic school name for AI context test |
| `.worktrees/classcode-fix/...` `Zawadi Junior approves` | env template comment | School-specific copy approval note |

### C — The trap: `zawadi-` as a **naming convention**, not a name

`deploy-release.sh` and `platform-console/server.js` use `zawadi-` as a **prefix pattern** for school compose projects:

```bash
# deploy-release.sh:74
[[ "$project" =~ ^zawadi-[a-z0-9]+([_-][a-z0-9]+)*$ ]] || fail "School compose project is invalid."

# platform-console/server.js:201
inst.kind === 'main' ? 'zawadijrn' : `zawadi-${inst.id}`
```

This is **live convention** — most school stacks on the host are named `zawadi-<slug>` (see the 13 listed above).

**13 of 18 instances carry the `zawadi` prefix in their Docker project name** (verified against `deploy/instances.manifest.json`):

`zawadijrn`, `zawadi-demoschool`, `zawadi-waso-cs`, `zawadi-daawa-cs`, `zawadi-barracks-comprehesive-school`, `zawadi-ibse`, `zawadi-goda`, `zawadi-mwangaza-cs`, `zawadi-malkagalla`, `zawadi-gamachu-school`, `zawadi-memu-school`, `zawadi-alrahma`, `zawadi-trevorsacaemy`

Renaming these means renaming Docker compose projects, which means **renaming their volumes**, which means **losing their databases**.

> **Rule: convention C is out of scope for this scope.** It is a *future* migration (§5), gated on a volume-migration runbook that does not exist yet. Do not touch `zawadi-<slug>` compose projects here.

---

## 2. Why `zawadi_sms` is the single most dangerous token

`zawadi_sms` is the **database name** (`docker-compose.yml:11` default, `deploy-release.sh:677`, `server/.env`).

Renaming a Postgres database is not a find-and-replace:

- Every `.env` on every instance references it in `DATABASE_URL`
- `deploy-release.sh` defaults `db_name="${db_name:-zawadi_sms}"` when env is absent
- Backups are named/tagged by it (`backup_dir: /srv/zawadi/backups`)
- The console's restore path may assume it

**Do not rename it in this scope.** Add an alias instead:

```dotenv
# In each instance env file, going forward:
DB_NAME=trendscore
# Existing instances keep zawadi_sms until §5's migration runs.
```

And change the **default** in code to be explicit rather than silent:

```yaml
# docker-compose.yml
POSTGRES_DB: ${DB_NAME:?Set DB_NAME in .env}   # was: ${DB_NAME:-zawadi_sms}
```

> **Risk:** making `DB_NAME` required will break any stack whose env file omits it. **Check every env file on the host first.** If any omit it, keep the default and note it.

---

## 3. The Docker volume problem (read before renaming anything)

Docker volumes are keyed by **compose project + volume name**:

```
zawadijrn_postgres_data      ← JRN's actual database, on disk
zawadi-waso-cs_postgres_data ← Waso CS's database
```

Rename the compose project from `zawadijrn` to `trendscore-jrn` and compose will create a **new, empty** `trendscore-jrn_postgres_data`. The old volume still exists but nothing mounts it. **The school appears to have lost all data.**

### Therefore: container and image renames are safe, project renames are not

| Rename | Safe? | Why |
|---|---|---|
| `zawadi-frontend` container name → `trendscore-frontend` | ✅ | Container names are ephemeral; `deploy-release.sh` recreates them |
| `ghcr.io/amalgamate/zawadi-*` image path | ⚠️ | Safe but requires publishing new tags **and** updating every instance env (`BACKEND_IMAGE`/`FRONTEND_IMAGE`). Do it in one release with both tags pushed |
| `zawadi-network` → `trendscore-network` | ✅ | Recreated on `up`; no data |
| `zawadi-db` / `zawadi-redis` container names | ✅ | Same |
| `zawadijrn` compose project | ❌ **never** | Orphans the volume |
| `zawadi-<slug>` compose projects (13 of them) | ❌ **never in this scope** | Orphans 13 volumes |

> **The image rename needs a dual-publish window.** Push `trendscore-backend:latest` **and** keep `zawadi-backend:latest` updated for one release cycle. Update instance envs to point at the new name, verify, then stop publishing the old. A hard cutover will 404 every pull.

---

## 4. `/srv/zawadi/` — the host filesystem

40+ references across `deploy-release.sh`, `platform-console/server.js`, `scripts/provision-instance.sh`, and CI workflows. This is the **directory tree on the production host**, not a Docker volume.

Renaming it is a **filesystem move**, which means:

1. Stop every stack
2. `mv /srv/zawadi /srv/trendscore`
3. Update every path reference
4. Update every env file that points into it (`env_dir`, `backup_dir`, `apps_dir`)
5. Update the console's `CONSOLE_ENV_FILE` default (`platform-console/server.js:53`)
6. Update `instances.manifest.json` `defaults`
7. Update cron/systemd units on the host that reference the old path
8. Restart everything

**This is a maintenance-window operation, not a code change.** It must be its own runbook, not a PR.

**Recommendation: add a `ROOT_DIR` env indirection now, do the move later.**

```bash
# deploy-release.sh, top
ROOT_DIR="${TRENDSCORE_ROOT:-/srv/zawadi}"
```

Then every `/srv/zawadi/...` becomes `${ROOT_DIR}/...`. This makes the later move a one-line env change plus an `mv`, with no code change. **Do this in Scope 3; do the actual move in a separate maintenance window.**

---

## 5. What is deferred, and why

| Item | Deferred to | Reason |
|---|---|---|
| Rename `zawadi_sms` database | A DB-rename runbook | Every instance env + backups + restore path reference it |
| Rename `zawadijrn` / `zawadi-<slug>` compose projects | A volume-migration runbook | 12 Docker volumes would be orphaned |
| Move `/srv/zawadi` → `/srv/trendscore` | A maintenance window | Filesystem move with downtime; needs `ROOT_DIR` indirection first |
| Rename `zawadi.trendscore.co.ke` | **Never** | It is the school's live domain |
| Rename `Zawadi Junior` school record | **Never** | Real customer name |

---

## 6. Execution order

**Each step is its own PR and its own deploy. Do not batch.**

### Step 1 — Indirection, no renames
- Add `ROOT_DIR="${TRENDSCORE_ROOT:-/srv/zawadi}"` to `deploy-release.sh`; replace all hardcoded `/srv/zawadi` with `${ROOT_DIR}`
- Add `CONSOLE_ROOT_DIR` env to `platform-console/server.js:53,87-97,129`
- **Zero behaviour change.** Verify a deploy still works.

### Step 2 — Container and network names (safe)
- `docker-compose.yml`: `zawadi-db` → `trendscore-db`, `zawadi-redis` → `trendscore-redis`, `zawadi-network` → `trendscore-network`, `zawadi-backend` → `trendscore-backend`, `zawadi-frontend` → `trendscore-frontend`
- `docker-compose.stack.yml` — **the same changes must be made here too** (there are two compose files; editing one is a known trap)
- `deploy-release.sh:1120,452,1163-1254`
- Verify: `docker ps` shows new names, all stacks healthy, data intact

### Step 3 — Docker labels and cron
- `com.zawadi.service` → `com.trendscore.service`
- `zawadi-cron` → `trendscore-cron`
- `zawadi-lifecycle-primary-` → `trendscore-lifecycle-primary-`
- Verify: lifecycle rules still apply; cron still fires

### Step 4 — Image registry (dual-publish)
- `docker-publish.yml`: publish `trendscore-frontend|backend|console` **alongside** the existing `zawadi-*` tags
- Update `instances.manifest.json` defaults to the new names
- Update each instance env `BACKEND_IMAGE`/`FRONTEND_IMAGE`
- Deploy one canary (`demo`) first
- **Keep publishing `zawadi-*` for one full release cycle**

### Step 5 — Env templates and docs
- `.env.example:2`, `server/.env.example:2,105`
- `deploy/.env.school.template`
- `platform-console/package.json` name
- `docs/CODEBASE_INDEX.md`

### Step 6 — Retire the old image tags
- Only after every instance runs the new tags for a full cycle
- Remove `zawadi-*` from `docker-publish.yml`
- Verify: `docker inspect` on every running container shows a `trendscore-*` image

---

## 7. Verification after every step

- [ ] `docker ps --format '{{.Names}}'` — every name starts with `trendscore-` or is a school project (`zawadi-<slug>` stays)
- [ ] `docker volume ls` — **volume names unchanged** (this is the proof nothing was orphaned)
- [ ] Each stack health: `docker exec <backend> wget -qO- http://localhost:5000/api/health` → 200
- [ ] `zawadi.trendscore.co.ke` loads, school name still "Zawadi Junior", PDF letterhead unchanged
- [ ] `grep -rn "zawadi" --include=*.yml --include=*.json deploy/` — remaining hits are **all** school-B references, each with a comment explaining why
- [ ] No instance env file references a renamed image that does not exist

---

## 8. The one-line test for A vs B

Before changing any `zawadi`, ask:

> **"If I change this, does a school called Zawadi see something different?"**

- **Yes** → it is B. Do not change it.
- **No** → it is A. Change it.

The school's domain, its label, its PWA name, and its PDF letterhead all answer *yes*. The image tag, the container name, and the env template header all answer *no*.
