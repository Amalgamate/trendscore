# Rebrand Programme — Reading Order

Four documents, three scopes. **Read in order. Do not skip 00.**

| Doc | Purpose | Blocking |
|---|---|---|
| **00 — Local Dev & Deploy Contract** | Fixed ports, env files, dual-DB provisioning, deploy model, comparison protocol | **Yes** — all scopes verify against it |
| **01 — Scope: De-hardcode Branding** | Make colour/identity runtime config. TrendScore stays pixel-identical. | Yes — blocks 02 |
| **02 — Scope: EduGrow Skin** | Fill the brand slot with EduGrow's palette and assets | No — depends on 01 |
| **03 — Scope: De-Zawadi** | Remove legacy product name from infra, **without touching the school called Zawadi** | Independent of 01/02 |

---

## Why 00 comes first

You said success depends on being able to **honestly compare both brands locally before deploying**. That is a design constraint, not a testing detail.

So the contract fixes, up front:

- **TrendScore on `3000` / `5000`** (unchanged defaults)
- **EduGrow on `3100` / `5100`**
- **Two separate databases** (`zawadi_sms`, `edugrow_dev`)

Separate databases are load-bearing. Share one and both brands read the same `School.primaryColor` override — you could never tell whether a colour came from the brand tier or a leftover school setting. The comparison would be theatre.

Only one code change unlocks this: `vite.config.js:25,30` hardcodes the proxy to `localhost:5000`. It becomes `process.env.VITE_API_PROXY_TARGET`, defaulting to `5000` so nothing regresses.

---

## The three scopes in one line each

**01** changes *where colour comes from* — a four-tier token system where the school override (tier 3) resolves against the vendor brand (tier 2), instead of a hardcoded literal in `App.jsx:191`. TrendScore's appearance must not change at all.

**02** changes *what the vendor brand is* — one `[data-brand="edugrow"]` CSS block plus an asset set. It should touch almost no component files. If it needs to touch many, 01 was incomplete.

**03** removes *the old product name* from Docker, images, env templates and the host filesystem. It is **not a rename** — `zawadi` means two different things, and one of them is a paying school.

---

## The distinction that makes 03 dangerous

| `zawadi` means | Example | Action |
|---|---|---|
| Legacy **product** name | `zawadi-backend` image, `zawadi_sms` DB, `/srv/zawadi/apps` | Rename |
| A real **school** | `zawadi.trendscore.co.ke`, instance `jrn`, "Zawadi Junior" | **Never touch** |

The test before changing any occurrence:

> **"If I change this, does a school called Zawadi see something different?"**
> Yes → it is the school. Do not change it. No → it is the product name. Change it.

A third category also exists and is **out of scope**: `zawadi-` as a *prefix convention* for school compose projects (`zawadi-waso-cs`, `zawadi-ibse`, …). **13 of 18 instances** carry it in their Docker project name. Renaming those orphans their Docker volumes and loses their data. 03 defers them behind a volume-migration runbook that does not yet exist.

---

## The invariant all scopes share

> **TrendScore must be screenshot-identical to `main` after every single step.**

Capture the baseline before starting (00 §6). Diff after every step. If a diff appears, it is a bug — revert rather than investigate forward.

---

## Suggested sequencing

**01 → 02** is a hard dependency chain. **03 is independent** and can run in parallel on a separate branch — but not in the same worktree, and not in the same deploy window.

If running sequentially, do **03 first**: it is the smallest risk surface (no user-visible change, no frontend), it de-risks the deploy tooling, and it means EduGrow ships on `trendscore-*` images rather than inheriting the legacy name.

If running in parallel, **03 must not touch `vite.config.js`, `src/`, or `server/src/config/productIdentity.ts`** — 01 owns those.

---

## What is deliberately *not* in any scope

Container **project** renames, the `zawadi_sms` database rename, the `/srv/zawadi` filesystem move, merging `School.brandColor` into `primaryColor`, making the toolbar follow the brand, dark mode, and the Flutter app. Each is listed with a reason in 01 §8, 03 §5, or 03 §3. They are not oversights — touching any of them orphans data or expands scope past what a skin needs.
