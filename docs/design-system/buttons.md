# Buttons — the size scale and the loading state

Every button in the app comes from one primitive. This document is the rulebook.

## Why this exists

Before December 2026 there was no standard. The `ui/button.jsx` primitive had
four sizes, but almost nothing used them: there were ~40 hand-rolled heights
(`h-6` through `h-12`) across the app, and a "small" button was defined three
different ways depending on which page you were on.

The worst case was the Planner page bar, which used `h-7` / `text-[11px]` —
two steps below anything else on the same screen. A 28px control next to a 40px
one does not read as "secondary", it reads as a mistake. That is what the
"some feel tiny" report was pointing at.

There was also no loading state in the primitive, so ~590 call sites each
invented their own spinner with a `Loader2` icon and a `saving ? … : …` label
swap. They were not wrong, just inconsistent — some swapped the label, some did
not, some disabled the button, some forgot.

## The scale

`src/components/ui/button.jsx`, `size` variant. Heights are **fixed**, never
`py-*`, so a row of buttons cannot go ragged when one swaps its label.

| Size | Height | Text | Padding | Use for |
|---|---|---|---|---|
| `xs` | 28px (`h-7`) | 11px | square, 28×28 | **Icon only.** Row menus, inline clear, steppers. Never carries a label. |
| `sm` | 32px (`h-8`) | 12px (`text-xs`) | `px-3` | Secondary actions inside a toolbar or card header. |
| `default` / `md` | 40px (`h-10`) | 14px (`text-sm`) | `px-4` | **The default.** Every primary action on a page. |
| `lg` | 44px (`h-11`) | 14px (`text-sm`) | `px-6` | The single primary action of a focused form. |
| `icon` | 40×40 | — | — | Icon-only, page-level (refresh, close). |
| `icon-sm` | 32×32 | — | — | Icon-only, inside a card header. |

### The four rules

1. **`md` (40px) is the default.** A page-level primary action — Add, Save,
   Export — is `md`. If you are reaching for `h-8` on a page header, stop: that
   is a toolbar size, not a page size.
2. **Nothing below 32px takes a text label.** If it needs a label it is `sm` at
   minimum. `xs` exists only so icon buttons can sit inside dense table rows
   without stretching them.
3. **One primary per view.** Two blue buttons side by side means neither is
   primary. The second one is `secondary` or `outline`.
4. **`rounded-[4px]`.** The primitive already sets it. Never override with
   `rounded-md` (6px) or `rounded-lg` (8px) — the app-wide rule is 4px.

### Variants

| Variant | Look | Use for |
|---|---|---|
| `default` | solid brand-purple | the primary action |
| `destructive` | solid rose | delete, revoke, force-logout |
| `outline` | 1px brand-purple border | secondary action that still matters |
| `secondary` | white with a slate border | neutral action (Export, Filter, Cancel) |
| `ghost` | no border, tint on hover | tertiary, usually icon-only |
| `link` | underline on hover | inline navigation inside text |

## The loading state

```jsx
<Button onClick={save} loading={saving} loadingLabel="Saving…">
  Save changes
</Button>
```

What `loading` does:

- swaps the leading icon for a spinning `Loader2`;
- sets `aria-busy="true"`;
- sets `disabled` (so a double-click cannot fire twice);
- keeps the button's **width** — height and padding are fixed, and the icon
  slot is the same size, so the label does not jump.

Pass `loadingLabel` **only when the verb actually changes** ("Save" →
"Saving…"). If the label would stay the same ("Refresh"), omit it — a label
that swaps for no reason is just motion. The icon is enough.

### Hand-rolled buttons

Most buttons in the app are plain `<button>` elements, not the primitive. They
still follow the same contract:

```jsx
<button
  type="button"
  onClick={refresh}
  disabled={loading}
  aria-busy={loading || undefined}
  className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
>
  <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
  {loading ? 'Refreshing…' : 'Refresh'}
</button>
```

The four things to get right, every time:

1. `h-10` + `px-4` + `text-sm` for a page action (or `h-8`/`px-3`/`text-xs` in
   a toolbar);
2. `inline-flex items-center gap-2` so the icon and label sit on one baseline;
3. `disabled={busy}` **and** `aria-busy={busy || undefined}`;
4. the icon spins and, if the verb changes, the label says so.

## Auditing

If a button looks wrong, the question to ask is which of the four sizes it is
supposed to be — not what height looks right in isolation. A 28px control on a
40px page is the bug; the fix is almost always `h-10`.
