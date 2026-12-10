# Typography

The platform has one font and one type scale. This document is the contract;
`src/design-system/typography.css` is the implementation.

## The font

**Outfit**, self-hosted via `@fontsource/outfit` (weights 300–600 only).

Two rules that are not up for discussion:

1. **One font for every school.** The font is not school-configurable. A
   per-tenant font means a different letterform on every screen, and the
   dense planner and roster layouts stop aligning the moment the x-height
   changes.
2. **Weight never exceeds 600 (semibold).** Enforced in two places:
   `tailwind.config.js` remaps `font-bold`/`font-extrabold`/`font-black` to
   600, and a base rule in `src/index.css` catches inline styles and raw CSS.
   Outfit has low stroke contrast, so 700+ reads as a blunt slab rather than
   emphasis — especially at 10–11px.

## The scale

Nine steps, named for the job the text does. If you are unsure, use `body`.

| Utility | Size | Line height | Use for |
|---|---|---|---|
| `text-micro` | 9px | 1.4 | Only where space is physically constrained: dense calendar chips, table badges. Never prose. |
| `text-caption` | 10px | 1.45 | Metadata under a value — timestamps, "All day", helper hints. |
| `text-label` | 11px | 1.45 | The uppercase micro-label above a field or stat. |
| `text-body-sm` | 13px | 1.5 | Dense body text: table cells, list rows, form inputs. |
| `text-body` | 14px | 1.55 | **The default.** Body copy, most UI text. |
| `text-body-lg` | 16px | 1.6 | Lead paragraphs, comfortable reading blocks. |
| `text-title` | 18px | 1.4 | A card or panel heading. |
| `text-heading` | 22px | 1.3 | The page title. **One per screen.** |
| `text-display` | 30px | 1.2 | Reserved for a hero number or landing headline. |

Line heights are per-step on purpose: small text needs a looser ratio to stay
legible, large text needs a tighter one or the lines drift apart. Tracking
tightens as size grows.

## Headings

Use the semantic element, not a class, for structure — and let the scale pick
the size:

- `<h1>` — page title, one per screen. `text-heading`
- `<h2>` — card or panel title. `text-title`
- `<h3>` — sub-section inside a card. `text-body-lg`
- `<h4>`+ — dense sub-labels. `text-body` and below

`SectionHeader` from `@/design-system/components` already maps `level` onto
these, so `<SectionHeader level="h2" />` and `<h2 className="text-title" />`
are the same size. Prefer the component.

## Rules

1. **Use a named step.** `text-[10px]` is a compatibility net for 2,966
   existing call sites, not a thing to add. New code uses `text-caption`.
2. **Never set size and line-height independently.** The step carries both.
   Overriding one without the other is how pages drift apart.
3. **Do not invent an in-between size.** If 13px and 14px both feel wrong,
   the layout is wrong, not the scale.
4. **Uppercase micro-labels** pair `text-label` with
   `uppercase tracking-[0.06em]`. Do not hand-tune the tracking per screen.

## What was wrong before

`fontSize` was absent from `tailwind.config.js`, so `text-xs`/`text-sm` fell
through to Tailwind's defaults while 2,966 hand-written pixel sizes formed a
de-facto scale nobody had chosen. Arbitrary sizes also carried **no
line-height**, so a 10px label and a 13px cell inherited the same leading.
That combination is why the inbox and the dashboard read as different
products even though both "looked fine" in isolation.

## Changing the scale

Edit the `--text-*` variables in `src/design-system/typography.css`. Tailwind
utilities and the TS tokens both read those variables, so they cannot drift.
Then update the table above and re-run the guard:

```
npx vitest run src/utils/typographyScale.test.js
```

The guard fails if a utility, a CSS variable, or the TS token goes missing,
or if any component declares a font size outside the scale.
