# LOCAL DEV & DEPLOY CONTRACT — Dual Brand

**Read this before Scope 1 or Scope 2.** Both scopes are verified against this contract.
Nothing in either scope is "done" until it runs on these ports and deploys through these steps.

---

## 1. Fixed ports — the whole point

Two brands must be runnable **side by side, simultaneously, on this one machine**, so a human can put the two browsers next to each other and compare honestly.

| Brand | Frontend | Backend API | Database | Env files |
|---|---|---|---|---|
| **TrendScore** | `http://localhost:3000` | `http://localhost:5000` | `zawadi_sms` | `.env` + `server/.env` |
| **EduGrow** | `http://localhost:3100` | `http://localhost:5100` | `edugrow_dev` | `.env.edugrow` + `server/.env.edugrow` |

**These ports are reserved. Do not reassign them.**

- `3000` / `5000` = TrendScore. Already the defaults everywhere. **Do not change.**
- `3100` / `5100` = EduGrow. Chosen to stay clear of `kill-ports` (`3000,3001,3002,5000`) and of Vite's `strictPort` collision.

> **Why not the same backend with a different `data-brand`?**
> Because then both brands share one school record, one set of `School.primaryColor` overrides, and one cache. You could never tell whether a colour came from the brand tier or a leftover school override. **Separate DBs is what makes the comparison honest.** This is the single most important decision in this document.

---

## 2. What has to become configurable (currently hardcoded)

| Setting | Current state | Required |
|---|---|---|
| Backend port | `server/src/index.ts:16` → `process.env.PORT \|\| 5000` | ✅ already env-driven |
| Vite dev port | `vite.config.js:17` → `process.env.VITE_PORT \|\| 3000` | ✅ already env-driven |
| **Vite proxy target** | `vite.config.js:25,30` → **hardcoded `http://localhost:5000`** | ❌ must read `VITE_API_PROXY_TARGET` |
| **Vite `strictPort`** | `true` (line 18) | keep `true` — a silent port shift is worse than a crash |
| Root `.env` | has `VITE_API_URL`, `PORT` | needs `VITE_PORT`, `VITE_API_PROXY_TARGET` |
| `server/.env` | has `PORT`, `DATABASE_URL` | fine |

### The one code change required

`vite.config.js` — replace the hardcoded proxy targets:

```js
const API_TARGET = process.env.VITE_API_PROXY_TARGET || 'http://localhost:5000';

// ...
    proxy: {
      '/api':       { target: API_TARGET, changeOrigin: true, secure: false },
      '/socket.io': { target: API_TARGET, changeOrigin: true, secure: false, ws: true },
    },
```

> **Regression risk:** if `VITE_API_PROXY_TARGET` is unset, the fallback is `5000`, so TrendScore behaves exactly as today. This change is safe to land alone.

---

## 3. Env file layout

Create these. **Never commit real secrets** — these are local-only and must be in `.gitignore`.

### `.env` (TrendScore — already exists, extend it)

```dotenv
VITE_PORT=3000
VITE_API_URL=http://localhost:5000/api
VITE_API_PROXY_TARGET=http://localhost:5000
```

### `.env.edugrow` (new)

```dotenv
VITE_PORT=3100
VITE_API_URL=http://localhost:5100/api
VITE_API_PROXY_TARGET=http://localhost:5100
VITE_BRAND=edugrow
```

### `server/.env.edugrow` (new)

```dotenv
NODE_ENV=development
PORT=5100
DATABASE_URL=postgresql://postgres:<same-password>@localhost:5432/edugrow_dev?schema=public
DIRECT_URL=postgresql://postgres:<same-password>@localhost:5432/edugrow_dev?schema=public
FRONTEND_URL=http://localhost:3100
API_URL=http://localhost:5100/api
VENDOR_BRAND=edugrow
# Copy every other key from server/.env verbatim (JWT secrets, ENCRYPTION_KEY,
# BIOMETRIC_ENCRYPTION_KEY, SMTP, CLOUDINARY, VAPID, AI_PROVIDER…).
# Different JWT secrets from TrendScore so a token cannot cross brands.
JWT_SECRET=<generate a NEW one>
JWT_REFRESH_SECRET=<generate a NEW one>
```

> **Important:** do **not** reuse TrendScore's `JWT_SECRET`. If a token minted on 3000 is accepted on 3100 you will have silently proven the two brands share an identity plane, which they must not.

---

## 4. npm scripts to add

In root `package.json`:

```json
"dev:edu":        "concurrently -k \"npm run dev:backend:edu\" \"wait-on tcp:5100 && npm run dev:frontend:edu\"",
"dev:backend:edu": "npm --prefix server run dev:edu",
"dev:frontend:edu": "cross-env VITE_PORT=3100 VITE_API_PROXY_TARGET=http://localhost:5100 vite",
"dev:both":       "concurrently -k -n TS-BE,TS-FE,EG-BE,EG-FE -c blue,cyan,green,magenta \"npm run dev:backend\" \"npm run dev:frontend\" \"npm run dev:backend:edu\" \"npm run dev:frontend:edu\"",
"kill-ports":     "…existing… + 3100,5100"
```

In `server/package.json`:

```json
"dev:edu": "cross-env DOTENV_CONFIG_PATH=.env.edugrow tsx watch src/index.ts"
```

> **Verified:** `server/src/index.ts:1` is `import 'dotenv/config'`, so `DOTENV_CONFIG_PATH` is honoured.
>
> **Gotcha — do not use `nodemon` here.** `server/nodemon.json` sets `"exec": "tsx src/index.ts"`, which spawns a child process. `cross-env` on the `nodemon` invocation sets the var on *nodemon*, and it may not propagate into the spawned `tsx`. `tsx watch` runs in-process, so the var is always visible. If you prefer nodemon, use `nodemon --exec "cross-env DOTENV_CONFIG_PATH=.env.edugrow tsx src/index.ts"` instead.

---

## 5. Database provisioning for EduGrow (once)

```bash
# 1. Create the database (needs the same local postgres as TrendScore)
psql -U postgres -h localhost -c "CREATE DATABASE edugrow_dev;"

# 2. Replay every migration — same order, same set
cd server
for d in prisma/migrations/2026*; do
  PGPASSWORD=<pw> psql -U postgres -h localhost -d edugrow_dev -f "$d/migration.sql" 2>&1 \
    | grep -v "already exists" || true
done

# 3. Generate the client and seed
npx prisma generate
npx ts-node prisma/seed.ts
```

> **Known hazard:** some migrations are non-idempotent and emit `already exists` on replay. Those errors are **benign** and must be filtered, not fixed. Do not "clean up" migration SQL to make replay quiet — that would change production behaviour.

> **Do not use `prisma db push`** on this schema. It fails on `presence_rules_school_rule_unique` (the index is required by a constraint). Migrations only.

---

## 6. The comparison protocol (this is the acceptance test)

Once both are running:

1. Open `http://localhost:3000` and `http://localhost:3100` in two windows, side by side.
2. On **both**, log in as the seeded admin.
3. Visit the same six routes on both: `/login`, dashboard, fees, student dashboard, settings, timetable.
4. **On TrendScore: nothing may have changed** versus the baseline screenshots from `main`.
5. **On EduGrow: every brand surface must differ** (primary, accent, header) while every semantic surface must match (success green, warning amber, danger red, assessment EE/ME/AE/BE).

If any of points 4–5 fails, the scope that caused it is not done.

**Capture the baseline before touching anything:**

```bash
git checkout main
vite build --outDir .baseline-ts
npx serve .baseline-ts -l 4100
# screenshot the six routes to .baseline-ts/shots/
```

> Note: the sandbox delete shim blocks reusing an existing outDir. Always build to a fresh directory name (`.baseline-ts`, `build-check-1`, `build-check-2`, …).

---

## 7. Deployment model

### Local → staging → production, per brand

| Brand | Stack id | Domain | Compose project | Env file |
|---|---|---|---|---|
| TrendScore | existing (`jrn`, `ighs`, …) | `*.trendscore.co.ke` | unchanged | unchanged |
| EduGrow | `edugrow` (new) | `app.edugrow.co.ke` | `edugrow` | `/srv/zawadi/apps/env/.edugrow.env` |

### Key decision: one image, two brands

**Do not build a second image.** The same `ghcr.io/amalgamate/zawadi-frontend` and `-backend` images serve both brands. Brand is selected by the `VENDOR_BRAND` env var, read at runtime by the backend and delivered to the frontend via `/api/schools/public/branding`.

This is what makes Scope 1 worth doing. If you build two images you have forked the codebase and every future fix ships twice.

### Deploy steps for a new brand

1. Add the instance to `deploy/instances.manifest.json`:

```json
{
  "id": "edugrow",
  "label": "EduGrow",
  "tier": "production",
  "active": true,
  "deployment_allowed": true,
  "kind": "stack",
  "compose_project": "edugrow",
  "env_file": "/srv/zawadi/apps/env/.edugrow.env",
  "public_domain": "app.edugrow.co.ke",
  "notes": "Second brand. Same images as TrendScore; brand comes from VENDOR_BRAND=edugrow."
}
```

2. Provision the server: create `/srv/zawadi/apps/env/.edugrow.env` with `VENDOR_BRAND=edugrow`, its own `DATABASE_URL`, its own `JWT_SECRET`, its own WhatsApp auth dir.
3. Run `deploy/deploy-release.sh` for that stack — nginx + certbot are already per-domain (`BIND_DOMAIN_SUFFIX` is configurable).
4. Health check: `docker exec edugrow-backend wget -qO- http://localhost:5000/api/health` → 200.

### Do NOT do these (they will break production)

| Action | Why it breaks |
|---|---|
| Rename `zawadi-*` containers / `zawadi_sms` DB / `zawadi-network` | Docker volumes are keyed by name — rename orphans the data |
| Change `PRODUCT_STORAGE_PREFIX` from `trendscore` | Feeds S3/Cloudinary object keys — orphans every uploaded file |
| Reuse TrendScore's `JWT_SECRET` for EduGrow | Cross-brand token acceptance |
| Reuse TrendScore's `WHATSAPP_AUTH_DIR` | Two Baileys sessions fighting one phone number |
| Run two stacks without a RAM check | Host is 7.8 GB with several stacks already; each stack ≈1 GB |

---

## 8. Definition of done for the contract itself

- [ ] `npm run dev` → TrendScore on 3000/5000, unchanged
- [ ] `npm run dev:edu` → EduGrow on 3100/5100, green skin
- [ ] `npm run dev:both` → all four processes, no port collision
- [ ] Both DBs migrate cleanly from scratch
- [ ] TrendScore screenshot diff vs `main`: zero
- [ ] EduGrow brand surfaces differ, semantic surfaces identical
- [ ] `deploy/instances.manifest.json` accepts the `edugrow` entry without schema errors
