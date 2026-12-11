# SCOPE 1 — De-hardcode Branding

**Goal:** make brand colour and identity a **runtime configuration**, not a compiled-in literal.
**Outcome:** the same Docker image renders TrendScore on one domain and EduGrow on another.
**Deliverable of this scope:** TrendScore looks *pixel-identical*. EduGrow's skin is Scope 2.

**Prerequisite:** `00-LOCAL-DEV-AND-DEPLOY-CONTRACT.md` — you need ports 3000/5000 and 3100/5100 running to verify any of this.

---

## 0. The rule that governs every step

> **After every step, TrendScore must be screenshot-identical to `main`.**
> Scope 1 changes *where colour comes from*, never *what colour is shown*.

If a screenshot differs, it is a bug. Revert and re-read.

---

## 1. Why this is not a find-and-replace job

`#030b82` appears 29 times as a literal, and means different things in different places:

| Context | Meaning | Must become |
|---|---|---|
| Button / header background | the brand colour | `var(--brand-primary)` |
| Body copy | dark readable ink | `var(--text-strong)` |
| Border at 30% | brand tinted | `rgb(var(--brand-primary-rgb) / 0.3)` |

A blind regex flattens these and silently destroys contrast. **Every substitution is a judgement call** — use §5.2.

---

## 2. Current state (verified — do not re-investigate)

### Three competing sources of colour truth, all live

| # | Source | File | Status |
|---|---|---|---|
| 1 | CSS custom properties | `src/index.css:3-68` | **Winner** — only mechanism supporting runtime theming |
| 2 | TypeScript token object | `src/design-system/colors.ts` | Complete, but imported by **exactly 1 file** (`AccountantDashboard.jsx`) |
| 3 | Tailwind `brand` block | `tailwind.config.js:42-50` | Partly duplicated from #1, partly hardcoded |

**Decision made: CSS custom properties win.** They support runtime re-theming per school, alpha compositing, and `prefers-color-scheme`. A TS object cannot be re-themed at runtime at all.

`colors.ts` is **demoted to a generated mirror** (§4.3) — kept only because 28 canvas/PDF files cannot read CSS vars.

### Literal inventory

| Form | Count |
|---|---|
| Hex in `src/components` + `src/pages` | 1,778 |
| Tailwind arbitrary classes (`bg-[#030b82]`) | 620 |
| `rgba(r,g,b,a)` | 102 |
| Short hex | 61 |
| **Total** | **~2,561** |

### Top values — the leverage

| Value | Uses | Tier | Token |
|---|---|---|---|
| `#ff7900` | 141 | brand | `--brand-accent-warm` |
| `#06285a` | 129 | brand | `--brand-primary-deep` |
| `#3b1fa3` | 95 | brand | `--brand-accent-violet` |
| `#64748b` | 84 | semantic | `--text-muted` |
| `#002c60` | 64 | brand | `--brand-primary-deep` |
| `#10b981` | 54 | semantic | `--state-success` |
| `#e2e8f0` | 50 | semantic | `--border-subtle` |
| `#6b7280` | 43 | semantic | `--text-muted` |
| `#00a09d` | 42 | brand | `--brand-secondary` |
| `#f59e0b` | 39 | semantic | `--state-warning` |
| `#3b82f6` | 37 | brand | `--brand-accent-blue` |
| `#f8fafc` | 36 | semantic | `--surface-raised` |

> **The top three plus `#002c60` = 429 literals that exist in no token file anywhere.** Not a migration — a *discovery*.

### The four tiers

```
Tier 1  PRIMITIVE   raw values                     --blue-900: #030b82
Tier 2  VENDOR      TrendScore OR EduGrow          --brand-primary-fallback
Tier 3  SCHOOL      per-school runtime override    --brand-primary
Tier 4  SEMANTIC    must survive rebranding        --state-success
```

**Tier 3 resolves against Tier 2.** A school with no customisation leaves `--brand-primary` unset, so the vendor fallback shows through. This is the mechanism that lets an *uncustomised fresh install* differ between brands.

### The bug this scope must fix

`src/App.jsx:191` — `const primary = brandingSettings?.primaryColor || '#030b82';`

On a fresh install with no school branding, this **hardcodes TrendScore navy as the universal default**. Two consequences:

1. TrendScore's brand colour is `#030b82` *because it is a literal*, not because it is configured.
2. EduGrow could never diverge — it would inherit the same literal.

**Two more copies of the same defect:**
- `src/App.jsx:81` — `DEFAULT_BRANDING.primaryColor: '#030b82'`
- `server/src/controllers/school.controller.ts:124-128` — the "no school provisioned" response returns `primaryColor: '#030b82'`

### Adjacent inconsistency — do NOT fix here

`brandColor` and `primaryColor` are two columns meaning the same thing with **three different defaults**:

- `src/utils/brandingUtils.js:24` → `brandColor || '#1a3668'`
- `src/App.jsx:191` → `primaryColor || '#030b82'`
- `school.controller.ts:325` → `primaryColor || brandColor || '#520050'`

**`primaryColor` is authoritative.** Leave `brandColor` alone — the PDF letterhead path depends on it and it may hold real school data. Log as tech debt.

---

## 3. Step 1 — Split vendor fallback from school override

**Visual result: none.**

### 3.1 Create `src/styles/brand-tokens.css`

The single source of truth for Tier 1 + 2 + 4.

```css
/**
 * brand-tokens.css — SINGLE SOURCE OF TRUTH for colour.
 *
 * Tier 1 PRIMITIVE — raw values. Components never reference these.
 * Tier 2 VENDOR    — the brand. Switched via <html data-brand="...">.
 * Tier 4 SEMANTIC  — meaning. Must NOT change when the brand changes.
 *
 * Tier 3 (school override) is written at runtime by src/App.jsx onto :root
 * as inline style — intentionally absent from this file.
 */

:root {
  /* ── Tier 1: primitives ──────────────────────────────────────────────── */
  --blue-950: #02075e;
  --blue-900: #030b82;
  --blue-700: #1e26a1;
  --navy-800: #002c60;
  --navy-700: #06285a;
  --teal-600: #0d9488;
  --teal-700: #0a736a;
  --orange-500: #ff7900;
  --orange-600: #f47c20;
  --violet-600: #3b1fa3;
  --slate-50:  #f8fafc;
  --slate-200: #e2e8f0;
  --slate-300: #cbd5e1;
  --slate-500: #64748b;
  --slate-600: #6b7280;
  --slate-900: #0f172a;
  --green-600: #10b981;
  --amber-500: #f59e0b;
  --red-500:   #ef4444;

  /* ── Tier 2: vendor brand — DEFAULT (TrendScore) ─────────────────────── */
  --brand-primary-fallback:        var(--blue-900);
  --brand-primary-fallback-rgb:    3 11 130;
  --brand-primary-dark-fallback:   var(--blue-950);
  --brand-primary-deep-fallback:   var(--navy-700);
  --brand-secondary-fallback:      var(--teal-600);
  --brand-secondary-fallback-rgb:  13 148 136;
  --brand-secondary-dark-fallback: var(--teal-700);
  --brand-accent-1-fallback:       var(--orange-500);
  --brand-accent-1-fallback-rgb:   255 121 0;
  --brand-accent-2-fallback:       var(--violet-600);
  --brand-accent-2-fallback-rgb:   59 31 163;

  /* ── Tier 3 resolution: school wins, vendor fallback underneath ──────── */
  --brand-primary:        var(--brand-primary-fallback);
  --brand-primary-rgb:    var(--brand-primary-fallback-rgb);
  --brand-primary-dark:   var(--brand-primary-dark-fallback);
  --brand-primary-deep:   var(--brand-primary-deep-fallback);
  --brand-secondary:      var(--brand-secondary-fallback);
  --brand-secondary-rgb:  var(--brand-secondary-fallback-rgb);
  --brand-secondary-dark: var(--brand-secondary-dark-fallback);
  --brand-accent-1:       var(--brand-accent-1-fallback);
  --brand-accent-1-rgb:   var(--brand-accent-1-fallback-rgb);
  --brand-accent-2:       var(--brand-accent-2-fallback);
  --brand-accent-2-rgb:   var(--brand-accent-2-fallback-rgb);

  /* Legacy aliases — removed in Step 6. */
  --brand-purple:       var(--brand-primary);
  --brand-purple-rgb:   var(--brand-primary-rgb);
  --brand-purple-dark:  var(--brand-primary-dark);
  --brand-purple-light: var(--blue-700);
  --brand-teal:         var(--brand-secondary);
  --brand-teal-rgb:     var(--brand-secondary-rgb);

  /* ── Tier 4: semantic — NEVER rebranded ──────────────────────────────── */
  --state-success: #10b981;
  --state-warning: #f59e0b;
  --state-danger:  #ef4444;
  --state-info:    #0ea5e9;

  --text-strong: var(--slate-900);
  --text-muted:  var(--slate-500);
  --text-subtle: var(--slate-600);

  --surface-base:   #ffffff;
  --surface-raised: var(--slate-50);
  --border-subtle:  var(--slate-200);
  --border-strong:  var(--slate-300);

  /* ── Assessment scale — semantic, must not follow the brand ──────────── */
  --assessment-ee: #059669;
  --assessment-me: #0891b2;
  --assessment-ae: #f59e0b;
  --assessment-be: #dc2626;

  /* ── Chart series — ordered, stable ──────────────────────────────────── */
  --chart-series-1: var(--brand-primary);
  --chart-series-2: var(--brand-secondary);
  --chart-series-3: var(--blue-700);
  --chart-series-4: var(--orange-500);
  --chart-series-5: var(--violet-600);
  --chart-series-6: var(--green-600);
  --chart-series-7: var(--amber-500);
  --chart-series-8: var(--red-500);

  /* Toolbar: deliberately FIXED, independent of school brand.
     Value preserved verbatim from index.css:59-60. Changing it is a visual
     change and is out of scope. See REBRAND-NOTES.md. */
  --toolbar-bg:     #030b82;
  --toolbar-border: #02075e;
}
```

> **EduGrow's Tier 2 block is NOT in this file.** It ships in Scope 2. Scope 1 only defines the slot.

### 3.2 Wire it in and remove duplicates

In `src/index.css`, add as **line 2**:

```css
@import './styles/brand-tokens.css';
```

Then **delete** the now-owned lines from `src/index.css`:
- `:root` lines 27–42 (`--brand-primary` … `--brand-teal-rgb`)
- `:root` line 53 (`--text-primary`)
- `:root` lines 59–60 (`--toolbar-bg`, `--toolbar-border`) — moved verbatim above

> `--text-primary` is referenced by other rules in `index.css` (lines 99, 109, 120). Before deleting, **add** to `brand-tokens.css`:
> ```css
>   --text-primary: var(--brand-primary-dark);
> ```
> so those references keep resolving. Verify with a screenshot.

### 3.3 Rewrite the CSS-variable effect in `src/App.jsx`

Replace **lines 188–237** (comment `// CSS variables` through `}, [brandingSettings]);`).

Verified anchors: 188 = comment, 191 = `const primary = …`, 237 = dep-array close.

```js
  // CSS variables — Tier 3 (school override) only.
  // Vendor fallback (Tier 2) resolves in src/styles/brand-tokens.css.
  useEffect(() => {
    const root = document.documentElement;
    const vendor = brandingSettings?.vendorBrand || {};
    if (vendor.key) root.setAttribute('data-brand', vendor.key);
    else root.removeAttribute('data-brand');

    const toRgbTriplet = (hex) => {
      if (typeof hex !== 'string' || !hex.startsWith('#') || hex.length !== 7) return null;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `${r} ${g} ${b}`;
    };

    // A school value wins. An absent value must CLEAR the override so the
    // vendor fallback shows through — never write a hardcoded default here.
    const apply = (baseName, value) => {
      const triplet = toRgbTriplet(value);
      if (!triplet) {
        root.style.removeProperty(`--${baseName}`);
        root.style.removeProperty(`--${baseName}-rgb`);
        return;
      }
      root.style.setProperty(`--${baseName}`, value);
      root.style.setProperty(`--${baseName}-rgb`, triplet);
    };

    const darken = (hex, factor) => {
      const t = toRgbTriplet(hex);
      if (!t) return null;
      const [r, g, b] = t.split(' ').map(Number);
      const d = (v) => Math.max(0, Math.floor(v * factor)).toString(16).padStart(2, '0');
      return `#${d(r)}${d(g)}${d(b)}`;
    };

    apply('brand-primary', brandingSettings?.primaryColor);
    apply('brand-secondary', brandingSettings?.secondaryColor);
    apply('brand-accent-1', brandingSettings?.accentColor1);
    apply('brand-accent-2', brandingSettings?.accentColor2);

    const primaryDark = brandingSettings?.primaryColor && darken(brandingSettings.primaryColor, 0.85);
    const secondaryDark = brandingSettings?.secondaryColor && darken(brandingSettings.secondaryColor, 0.78);

    if (primaryDark) {
      root.style.setProperty('--brand-primary-dark', primaryDark);
      root.style.setProperty('--brand-purple-dark', primaryDark);
    } else {
      root.style.removeProperty('--brand-primary-dark');
      root.style.removeProperty('--brand-purple-dark');
    }
    if (secondaryDark) root.style.setProperty('--brand-secondary-dark', secondaryDark);
    else root.style.removeProperty('--brand-secondary-dark');
  }, [brandingSettings]);
```

### 3.4 Add `vendorBrand` to the payload

**`server/src/config/productIdentity.ts`** — append:

```ts
/**
 * Tier 2 vendor brand. One deployment serves exactly one brand; the active
 * brand is chosen by env so one image ships under TrendScore or EduGrow.
 */
export const VENDOR_BRAND_KEY = process.env.VENDOR_BRAND || 'trendscore';

export const VENDOR_BRAND = {
  key: VENDOR_BRAND_KEY,
  name: PRODUCT_NAME,
  displayName: PRODUCT_DISPLAY_NAME,
};
```

**`server/src/controllers/school.controller.ts`** — in `getPublicBranding`:
- add `import { VENDOR_BRAND } from '../config/productIdentity';`
- add `vendorBrand: VENDOR_BRAND,` to **both** the school branch (~line 114) and the no-school fallback (~line 117)

**`src/App.jsx`** — in `DEFAULT_BRANDING` (line 76), add:

```js
  vendorBrand: { key: '', name: '', displayName: '' },
```

The existing `...branding` spread in the fetch handler carries it through. No other change.

### 3.5 Step 1 acceptance

- [ ] `vite build --outDir build-check-1` succeeds
- [ ] Login page screenshot-identical to `main`
- [ ] Dashboard / fees / student dashboard / settings / timetable: identical
- [ ] `<html>` has **no** `data-brand` on TrendScore (env unset)
- [ ] A school with `primaryColor` set still overrides
- [ ] `npx eslint src/App.jsx` clean
- [ ] `--text-primary` still resolves (check one page that uses it)

---

## 4. Step 2 — Extract the undiscovered palette

**No component changes. No visual change.**

### 4.1 Classification table

| Literal | Tier | Token | Rationale |
|---|---|---|---|
| `#ff7900` | brand | `--brand-accent-warm` | Decorative accent, gradients |
| `#06285a` | brand | `--brand-primary-deep` | Deep navy, brand identity |
| `#002c60` | brand | `--brand-primary-deep` (merge) | Visually ~identical to `#06285a` |
| `#3b1fa3` | brand | `--brand-accent-violet` | Brand violet |
| `#f47c20` | brand | `--brand-accent-warm` (merge) | Orange variant |
| `#00a09d` | brand | `--brand-secondary` | Teal |
| `#1e3a8a` `#1d4ed8` `#2563eb` | semantic | `--state-info` | Generic blue = informational |
| `#8b5cf6` `#7c3aed` `#4f46e5` | semantic | `--chart-series-5` | Chart/gender, not brand |
| `#10b981` `#16a34a` `#059669` `#065f46` `#14b8a6` | semantic | `--state-success` | Green = good |
| `#f59e0b` `#b45309` `#f97316` | semantic | `--state-warning` | Amber = caution |
| `#ef4444` `#dc2626` | semantic | `--state-danger` | Red = bad |
| `#64748b` `#6b7280` `#94a3b8` `#475569` | semantic | `--text-muted` | Neutral text |
| `#0f172a` `#1e293b` `#111827` `#17213d` | semantic | `--text-strong` | Dark ink |
| `#f8fafc` `#f1f5f9` `#f3f4f6` | semantic | `--surface-raised` | Neutral surface |
| `#e2e8f0` `#e5e7eb` `#cbd5e1` `#d1d5db` | semantic | `--border-subtle` / `--border-strong` | Borders |

Add any missing primitive to Tier 1 only.

### 4.2 Generate the JS mirror

Create `scripts/generate-color-tokens.mjs`:
- reads `src/styles/brand-tokens.css`
- extracts every `--<name>: <value>` from `:root` and `[data-brand="edugrow"]`
- resolves `var()` one level
- emits `src/design-system/generated/colorTokens.ts` with header `// AUTO-GENERATED — DO NOT EDIT`
- exports `TRENDSCORE_TOKENS` and `EDUGROW_TOKENS` as `Record<string,string>`

`package.json`:
```json
"tokens:generate": "node scripts/generate-color-tokens.mjs",
"tokens:check": "node scripts/generate-color-tokens.mjs --check"
```

`--check` exits 1 if output would change → wire into CI so the mirror cannot drift.

### 4.3 Runtime resolver for the 28 canvas/PDF files

Create `src/utils/brandColor.js`:

```js
import { TRENDSCORE_TOKENS, EDUGROW_TOKENS } from '../design-system/generated/colorTokens';

const isBrowser = typeof document !== 'undefined';

/**
 * Resolve a brand token to a concrete hex.
 * jsPDF / canvas / Recharts cannot read CSS variables, so those call sites
 * use this instead of a literal. Falls back to the generated mirror when
 * getComputedStyle is unavailable (SSR / tests).
 */
export const resolveBrandColor = (tokenName, brandKey = 'trendscore') => {
  const cssVar = tokenName.startsWith('--') ? tokenName : `--${tokenName}`;
  if (isBrowser) {
    const live = getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim();
    if (live) return live;
  }
  const mirror = brandKey === 'edugrow' ? EDUGROW_TOKENS : TRENDSCORE_TOKENS;
  return mirror[cssVar] || '#000000';
};
```

### 4.4 Step 2 acceptance

- [ ] `npm run tokens:generate` produces the file
- [ ] `npm run tokens:check` exits 0
- [ ] Every §4.1 value has a token
- [ ] **No component file modified** — screenshots identical
- [ ] `npx tsc --noEmit` clean on the generated file

---

## 5. Step 3 — Migrate components by frequency

**The only step that touches components.**

### 5.1 Batches

| Batch | Values | Files | Literals removed |
|---|---|---|---|
| 3a | `#ff7900` `#06285a` `#3b1fa3` `#002c60` | ~60 | **429** |
| 3b | `#10b981` `#f59e0b` `#ef4444` | ~70 | 120 |
| 3c | `#64748b` `#6b7280` `#e2e8f0` `#f8fafc` | ~90 | 213 |
| 3d | remaining top-40 | ~110 | ~500 |
| 3e | long tail | ~120 | ~800 |

One batch per PR. 3a alone removes 24%.

### 5.2 Decision table — use this, not regex

| You see | Replace with |
|---|---|
| `bg-[#030b82]` on button/header/CTA | `bg-[var(--brand-primary)]` |
| `bg-[#030b82]/30` | `bg-[rgb(var(--brand-primary-rgb)/0.3)]` |
| `text-[#030b82]` on a link | `text-[var(--brand-primary)]` |
| `text-[#0f172a]` body copy | `text-[var(--text-strong)]` |
| `text-[#64748b]` caption | `text-[var(--text-muted)]` |
| `border-[#e2e8f0]` | `border-[var(--border-subtle)]` |
| `text-[#10b981]` "paid" badge | `text-[var(--state-success)]` |
| `bg-[#ef4444]` delete button | `bg-[var(--state-danger)]` |
| `linear-gradient(135deg,#06285a,#030b82)` | `linear-gradient(135deg, var(--brand-primary-deep), var(--brand-primary))` |
| `style={{ color: '#ff7900' }}` | `style={{ color: 'var(--brand-accent-warm)' }}` |
| `stroke="#3B1FA3"` on SVG | `stroke="var(--brand-accent-violet)"` |
| `doc.setDrawColor(3,11,130)` | **canvas** → `resolveBrandColor('--brand-primary')` |
| `fill={COLORS.brand.primary}` in Recharts | **chart** → `resolveBrandColor('--brand-primary')` |

### 5.3 Rules

- **Never** introduce a new token in Step 3. Add it in its own commit first.
- **Never** map a literal to a token whose TrendScore value differs. If `#ff7900` and `#f47c20` both → `--brand-accent-warm` but look different, **stop and ask**.
- **Never** touch `src/design-system/colors.ts` — generated.
- `#ffffff`/`#fff` → `--surface-base` only as a *background*; white *text* stays `text-white`.
- Call `resolveBrandColor` **inside** the render/export function, never at module top level (the CSS var may not be set at import time).

### 5.4 Step 3 acceptance (per batch)

- [ ] Screenshot diff vs previous batch: **zero**
- [ ] `npx eslint <changed>` clean
- [ ] `npm run tokens:check` exits 0
- [ ] `grep -c '#ff7900' src/` dropped by the expected count
- [ ] No file in the batch retains a literal from its list

---

## 6. Step 4 — Lint to prevent regression

Create `eslint-rules/no-color-literals.js` flagging:
1. Hex inside `className` (`bg-[#030b82]`)
2. Hex inside `style={{ }}` values
3. `rgba(`/`rgb(` inside `style={{ }}`

**Allowlist:** `src/styles/brand-tokens.css`, `src/design-system/generated/**`, `src/utils/brandColor.js`, `*.test.js`, any file calling `resolveBrandColor`.

Start as **warning**; flip to **error** after Step 3. CI fails if `tokens:check` is dirty.

---

## 7. Step 5 — Brand runtime (identity, not colour)

Colour is done by Step 4. This step handles the *text* and *assets*.

1. `index.html` — replace hardcoded `<title>`, `apple-mobile-web-app-title`, `theme-color` with an inline script reading `data-brand`. No fetch before paint.
2. `getPublicManifest` (`school.controller.ts:301`) — description and app name from `VENDOR_BRAND`.
3. The ~15 hardcoded brand strings: `LoginForm.jsx:1665`, `:1669`, `CommandPalette.jsx:175`, `LearnerProfile.jsx:946`, `SupportHub.jsx:79`, `KnowledgeBase.jsx:270`, `DeviceList.jsx:269`. Route through the branding context.
4. `src/config/productIdentity.js` — this static ES module still blocks one-image-two-brands. Move consumers to the branding context (touches ~15 files) **or** accept one image per brand. **Decide before starting.**

---

## 8. Out of scope — log in `REBRAND-NOTES.md`

| Item | Why |
|---|---|
| Merging `School.brandColor` into `primaryColor` | PDF path depends on it; may hold real data |
| Making `--toolbar-bg` follow the brand | Deliberate fixed navy; changing it *is* a visual change |
| Renaming `zawadi-*` containers / `zawadi_sms` | Loses Docker volumes |
| Changing `PRODUCT_STORAGE_PREFIX` | Orphans S3/Cloudinary files |
| Dark mode audit | `.dark` exists but out of scope |
| Flutter `apps/admin_app` | Separate codebase |

---

## 9. Reporting back

After each step report: files changed · literals removed (before → after) · screenshot diff result · any literal you could not classify (file:line + best guess) · anything that looked like a bug but was out of scope.

**Do not proceed to the next step until the current one is verified and merged.**
