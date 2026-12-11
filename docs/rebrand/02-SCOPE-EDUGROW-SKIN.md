# SCOPE 2 — EduGrow Brand Skin

**Goal:** EduGrow looks like its own product while running the identical backend and the identical image.
**Deliverable of this scope:** a skin, not a fork.

**Hard prerequisite:** Scope 1 complete and merged. You cannot do this first — Scope 1 creates the slot; Scope 2 fills it.

**Prerequisite:** `00-LOCAL-DEV-AND-DEPLOY-CONTRACT.md` — EduGrow must run on `3100`/`5100` against `edugrow_dev`.

---

## 0. The rule that governs this scope

> **Change Tier 2 (vendor) and Tier 4 (identity). Never change Tier 4-semantic.**
> **Never change a shared component's structure.** If a screen needs a different *layout*, that is a feature request, not a skin.

Scope 1 made colour configurable. Scope 2 is **almost entirely CSS and assets** — one `[data-brand="edugrow"]` block, a logo set, a manifest, and a handful of copy strings.

If Scope 2 requires touching more than ~20 component files, Scope 1 was incomplete. Stop and fix Scope 1 instead.

---

## 1. What a "skin" means here — the boundary

| Layer | In Scope 2? | How |
|---|---|---|
| Brand primary / secondary / accents | ✅ | `[data-brand="edugrow"]` CSS block |
| Logo, favicon, PWA icons, splash | ✅ | Asset swap via `VENDOR_BRAND` + `/branding/*` |
| Product name in UI copy | ✅ | Branding context (Scope 1 Step 5) |
| Manifest name / theme colour | ✅ | `getPublicManifest` reads `VENDOR_BRAND` |
| Email / SMS templates branding | ✅ | `server/src/config/productIdentity.ts` env vars |
| Login page illustration / hero | ✅ | Asset swap |
| Typography family | ⚠️ only if already tokenised | `--font-family-sans` in `typography.css` |
| Corner radius | ❌ | Global (`--radius: 0.25rem`) — changing it changes TrendScore too |
| Layout / navigation / information architecture | ❌ | Feature work |
| Feature availability | ❌ | Feature flags, not branding |
| Assessment colour scale (EE/ME/AE/BE) | ❌ **never** | Semantic — a learner's grade colour is not a brand decision |
| Success / warning / danger colours | ❌ **never** | Semantic |

> **The trap:** the temptation to "make EduGrow feel different" by changing the success green to EduGrow green. Then "Exceeding Expectations" and "Meeting Expectations" become the same colour. **Semantic colours are not yours to theme.**

---

## 2. Step 1 — Define the EduGrow palette

**Nothing gets coded until this table is agreed.**

The placeholder in Scope 1 is green/amber, chosen only so the mechanism was testable. Replace it deliberately.

### 2.1 Required decisions

| Role | Token | Placeholder | **Final** | Contrast target |
|---|---|---|---|---|
| Primary | `--brand-primary-fallback` | `#0e7c4a` | | ≥ 4.5:1 on white for text; ≥ 3:1 for UI |
| Primary dark | `--brand-primary-dark-fallback` | `#095c36` | | hover/pressed states |
| Primary deep | `--brand-primary-deep-fallback` | `#0a4f2f` | | headers, gradients |
| Secondary | `--brand-secondary-fallback` | `#d97706` | | ≥ 3:1 |
| Secondary dark | `--brand-secondary-dark-fallback` | `#b45309` | | |
| Accent 1 | `--brand-accent-1-fallback` | `#f59e0b` | | decorative |
| Accent 2 | `--brand-accent-2-fallback` | `#0ea5e9` | | decorative |

### 2.2 Contrast is a gate, not a preference

Every primary/secondary colour must pass WCAG AA against white **and** against `--surface-base`. Compute before committing:

```
relative luminance L = 0.2126R + 0.7152G + 0.0722B   (linearised channels)
contrast = (L1 + 0.05) / (L2 + 0.05)
```

If EduGrow's primary fails AA as *text*, it may still be used as a *surface* — but then `--brand-primary-foreground` must flip to white. **Do not discover this in production.**

### 2.3 Also decide

- **Logo:** full wordmark, mark-only, monochrome variant, favicon (16/32), PWA (44/71/150/192/310/512), maskable 512
- **Tagline / product name:** is it "EduGrow" or "EduGrow School Management"?
- **Support email / domain:** `support@edugrow.co.ke`? Confirm the domain is owned and DNS is ready
- **Does EduGrow ship the same feature set?** If not, note which modules are hidden — but implement via feature flags, not by skinning.

---

## 3. Step 2 — The Tier 2 block

Append to `src/styles/brand-tokens.css` (Scope 1 created this file; you are adding the second brand):

```css
/* ── Tier 2: vendor brand — EduGrow ───────────────────────────────────────
 * Activated by <html data-brand="edugrow">, set from VENDOR_BRAND=edugrow.
 * Only Tier 2 tokens belong here. Never semantic, never primitives.
 * ---------------------------------------------------------------------- */
[data-brand="edugrow"] {
  --brand-primary-fallback:        #0e7c4a;
  --brand-primary-fallback-rgb:    14 124 74;
  --brand-primary-dark-fallback:   #095c36;
  --brand-primary-deep-fallback:   #0a4f2f;
  --brand-secondary-fallback:      #d97706;
  --brand-secondary-fallback-rgb:  217 119 6;
  --brand-secondary-dark-fallback: #b45309;
  --brand-accent-1-fallback:       #f59e0b;
  --brand-accent-1-fallback-rgb:   245 158 11;
  --brand-accent-2-fallback:       #0ea5e9;
  --brand-accent-2-fallback-rgb:   14 165 233;
}
```

Then:
```bash
npm run tokens:generate   # regenerate the JS mirror for canvas/PDF
npm run tokens:check      # must exit 0
```

> **Every `-rgb` triplet must match its hex exactly.** They are two representations of one value. If they drift, alpha compositing (`bg-[rgb(var(--brand-primary-rgb)/0.3)]`) produces the wrong colour. The `tokens:check` gate exists to catch this.

---

## 4. Step 3 — Assets

### 4.1 File layout

```
public/branding/edugrow/
  logo.png            (full wordmark, transparent)
  logo-mark.png       (mark only)
  logo-white.png      (reversed, for dark headers)
  favicon.png
  apple-touch-icon.png
  stamp.svg
  icon-44.png  icon-71.png  icon-150.png  icon-192.png  icon-310.png  icon-512.png
  icon-maskable-512.png
```

Generate the icon set with the existing script — **do not hand-crop**:

```bash
node scripts/generate-icons.mjs --source public/branding/edugrow/logo-mark.png --out public/branding/edugrow
```

### 4.2 How the app picks them up

The frontend already reads logos from `/api/schools/public/branding`, which returns `logoUrl`, `faviconUrl`, `pwaLogoUrl`, `stampUrl`. Two options:

**Option A (preferred, no code):** set them on the `School` row during seeding for the EduGrow DB. The branding endpoint returns them and `App.jsx` applies them. Zero frontend changes.

**Option B (fallback when no school exists):** extend `VENDOR_BRAND` with asset paths and have `getPublicBranding`'s no-school branch return them.

> Prefer A. It keeps Scope 2 at zero frontend component changes.

### 4.3 Step 3 acceptance

- [ ] All icons render at correct size, no stretched aspect ratio
- [ ] Maskable icon has safe-zone padding (≥ 20% inset) or Android crops the logo
- [ ] Favicon visible in browser tab on `3100`
- [ ] `stamp.svg` renders in the PDF letterhead (`brandingUtils.js` path)

---

## 5. Step 4 — Copy and identity

Scope 1 Step 5 routes these through the branding context. Scope 2 supplies the *values*.

| Surface | File | Value for EduGrow |
|---|---|---|
| Login heading | `LoginForm.jsx:1665` | `EduGrow` |
| Login welcome | `LoginForm.jsx:1669` | `Welcome to EduGrow` |
| Command palette | `CommandPalette.jsx:175` | `EduGrow QuickJump` |
| AI engine label | `LearnerProfile.jsx:946` | `Powered by EduGrow AI` |
| Support copy | `SupportHub.jsx:79` | … |
| Knowledge base | `KnowledgeBase.jsx:270,276` | … |
| Device token copy | `DeviceList.jsx:269` | … |
| Email sender name | `server/.env.edugrow` | `EMAIL_FROM` |
| Support address | `server/.env.edugrow` | `SUPPORT_EMAIL` |
| Product name | `server/.env.edugrow` | `PRODUCT_NAME=EduGrow` |

> **`PRODUCT_TEMP_PASSWORD_PREFIX`** — currently `'TrendScore'`. Set to `'EduGrow'` for EduGrow. Cosmetic, but it appears in password-reset emails and confuses users if it says the wrong brand.

---

## 6. Step 5 — The six-route visual comparison

This is the acceptance test. Both running locally, per the contract.

| Route | TrendScore must | EduGrow must |
|---|---|---|
| `/login` | be **unchanged** from baseline | show EduGrow logo, green primary |
| Dashboard | unchanged | green header, green CTAs |
| Fees | unchanged | green primary; **success green unchanged** |
| Student dashboard | unchanged | green gradients; **assessment colours unchanged** |
| Settings | unchanged | green primary; colour picker still works |
| Timetable | unchanged | green accents; **subject colours unchanged** |

**Additionally, on EduGrow only:**
- [ ] A school that sets its own `primaryColor` still overrides EduGrow's green
- [ ] `--state-success` is still `#10b981` (not EduGrow green)
- [ ] EE/ME/AE/BE still render green/cyan/amber/red
- [ ] PDF letterhead shows EduGrow logo and colour
- [ ] PWA install prompt shows EduGrow name and icon
- [ ] No TrendScore string appears anywhere (`grep -ri trendscore src/` after Scope 1 Step 5 should be empty in UI paths)

---

## 7. Step 6 — What "done" means

- [ ] Scope 1 merged; TrendScore screenshot-identical to `main`
- [ ] EduGrow runs on `3100`/`5100` from `edugrow_dev`
- [ ] Both brands run **simultaneously** via `npm run dev:both`
- [ ] The six-route comparison passes in both directions
- [ ] Semantic colours provably unchanged (EE/ME/AE/BE, success/warning/danger)
- [ ] `npm run tokens:check` exits 0
- [ ] ESLint colour-literal rule is **error**, and clean
- [ ] Same image tag serves both brands (verify: `VENDOR_BRAND` is the only difference)
- [ ] `deploy/instances.manifest.json` has the `edugrow` entry and validates
- [ ] `REBRAND-NOTES.md` lists every deferred item with a reason

---

## 8. Failure modes to watch for

| Symptom | Likely cause |
|---|---|
| EduGrow shows navy | `data-brand` not set — `VENDOR_BRAND` env missing on the server |
| Some pages green, some navy | Scope 1 incomplete — literal not migrated in that file |
| Alpha tints look wrong | `-rgb` triplet drifted from hex — run `tokens:check` |
| Assessment badges went green | Someone themed a semantic token — revert immediately |
| Logo stretched | Icon generated from wrong aspect source |
| TrendScore changed | Scope 2 touched a shared component — revert |
| PDF still navy | `resolveBrandColor` called at module top level, cached before CSS var set |
| Both brands share a session | Reused `JWT_SECRET` — generate a new one for EduGrow |

---

## 9. Reporting back

Per step: files changed · assets added · screenshot comparison result (both brands) · any token you had to add · any place where you were tempted to change a shared component and why you didn't.
