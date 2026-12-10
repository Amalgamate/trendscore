# KPI Cards — the contract

Every dashboard, list header and module summary in the app shows numbers the
same way. This document is the rulebook.

## Why this exists

Before December 2026 there were **four** different KPI card implementations in
the codebase:

| Where | What it looked like |
|---|---|
| `design-system/components/KpiCard` | solid block, 30px figure, decorative orb |
| `LearnersList.jsx` | private copy, 36–40px figure, ghost icon bottom-right |
| `TeachersList.jsx` | private copy, 40px figure, inline chips row |
| `DashboardSummary.jsx` | private copy (`DashboardSummaryCard`), 40px figure, AI button |
| `pages/hr/*` | pale white cards with a tinted icon chip |

That is why some modules "didn't line up" — there was no single card to line up
to. Now there are **two** shared components, and they share one palette, one
radius, one padding and one type scale.

## The two components

Both live in `src/design-system/components/KpiCard.tsx` and are exported from
`src/design-system/components/index.ts`.

### `KpiCard` — the summary card

Four to six metrics across the top of a page. A large figure with a short
label above it and an optional sub-value.

```jsx
import { KpiCard } from '../../../design-system/components';

<KpiCard
  tone="navy"
  label="Total Staff"
  value={stats?.staffCount ?? '—'}
  subvalue="Active employees"
  icon={<Briefcase size={18} strokeWidth={2.2} />}
/>
```

- Figure: `text-display` (30px, semibold, tight leading)
- Label: `text-label` (11px, semibold, uppercase, wide tracking)
- Sub-value: `text-body-sm` (13px, medium)
- Padding 20px, radius 4px, min-height 8.25rem

### `MetricCard` — the metric-scale card

Used where the number *is* the subject: enrolment counts, attendance splits.
Bigger figure, an optional row of small stat pairs (`chips`), and a decorative
background icon.

```jsx
import { MetricCard } from '../../../design-system/components';

<MetricCard
  tone="forest"
  label="Attendance Today"
  value={todayPresent ?? '—'}
  chips={[
    { label: 'Present', value: todayPresent ?? '—', onClick: () => openPopup() },
    { label: 'Absent',  value: todayAbsent  ?? '—' },
  ]}
  icon={<GraduationCap size={90} strokeWidth={1} />}
/>
```

- Figure: 36px on small screens, 40px from `sm` up (semibold, tight leading)
- Label: `text-caption` (10px, semibold, uppercase, wide tracking)
- Sub-value: `text-body-sm` (13px, medium)
- Chips: value `text-body-lg` (16px, semibold), label `text-caption` (10px)

## The palette

Four solid hexes. No gradients — every card is one flat colour.

| Tone | Hex | Use for |
|---|---|---|
| `navy` | `#172554` | totals, head-count, primary figure |
| `teal` | `#0F766E` | money paid, positives, actions |
| `forest` | `#1B5E20` | healthy states, completion |
| `crimson` | `#9F1239` | absences, money owed, losses |
| `amber` | `#f59e0b` | drafts, pending, warnings |

Legacy `variant` names still resolve, so old screens don't change:
`primary → navy`, `success → forest`, `warning → amber`, `error → crimson`,
`neutral → teal`.

## Rules

1. **Never hand-roll a KPI card.** Import `KpiCard` or `MetricCard`. If a
   screen needs a third shape, add it to the design system — don't fork it
   locally.
2. **Never copy the palette.** Use `tone="navy"`, not `style={{ backgroundColor:
   '#172554' }}`. The hexes live in one place.
3. **Solid, not tinted.** A KPI card is a filled colour block with white text.
   A pale card with a coloured icon chip is a *different* component and reads
   as less important.
4. **No gradients.** `bg-gradient-to-br` on a KPI card breaks the flat-surface
   convention the app uses everywhere else.
5. **Radius is 4px.** Use `rounded-[4px]` (or the component's own styling).
   `rounded-lg`/`rounded-md` are not 4px.
6. **4 cards per row, then 2.** `grid-cols-2 xl:grid-cols-4` with
   `gap-3.5 sm:gap-4`.
7. **Label above, figure below, sub-value under the figure.** That order is
   what makes a column of cards scannable.

## Where they're used

| Module | Component | Count |
|---|---|---|
| HR Dashboard | `KpiCard` | 4 |
| HR Performance | `KpiCard` | 3 |
| HR Attendance | `KpiCard` | 4 |
| HR Payroll | `KpiCard` | 5 |
| Students List | `MetricCard` | 4 |
| Tutors List | `MetricCard` | 4 |

## Not a KPI card

- **Leave Management** — leave balances are a progress bar, not a metric. Left
  as a distinct pattern on purpose.
- **Staff Documents** — the four category tiles are a filter row. They are
  navigation, not metrics.
- **Staff Directory** — has no summary row at all; the table is the content.
