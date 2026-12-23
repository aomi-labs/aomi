# Design tokens: Chat and Build

Chat (widget, Portal) and Build use one token set. Colour, corner, shadow,
layer and motion literals live only in `design-tokens.css`.
`src/themes/default.css` maps the `aomi-*` roles onto them and defines the
utilities. Components use roles and utilities, never palette names or literals.
`pnpm run check:design-tokens` enforces this (see the end of this page).

## Palette

| Name | Light | Dark | Used for |
| --- | --- | --- | --- |
| `paper` | #faf6ee | #171b26 | page ground |
| `panel` | #ffffff | #202c40 | raised cards, Chat composer, sheets and menus |
| `ink` | #1c171d | #faf6ee | primary text |
| `brand-blue` | #233d69 | #faf6ee | logo mark and wordmark |
| `g0` | #f5eee6 | #1b2232 | `well` for sidebars and transaction steps |
| `g1` | #efe6de | #26354d | `surface` and `surface-2` for bands, secondary actions and tags |
| `g1-soft` | #f4ebe3 | #233048 | `hover` for rows and icon buttons |
| `g2` | #e7dbd2 | #31415b | `fill-hover` for controls with a gray fill |
| `line` | #d9d5cf | #455572 | `border` for hairlines and dividers |
| `g3` | #5c5257 | #bec8d8 | `muted` for secondary text |
| `g4` | #1c171d | #faf6ee | `action-primary` for the main action |
| `b2` | #e3edf6 | #273953 | `accent-subtle` for selected rows and user messages |
| `sky-strong` | #233d69 | #82b5d1 | `accent-strong` for links, focus, selection, switches and verification |
| `sky` | #233d69 | #82b5d1 | `accent` for progress and charts |
| `tip` | #333333 | #454545 | `tooltip`: every tooltip fill, white ink |
| `success` / `warning` / `danger` | #146344 / #804a08 / #9f2d43 | #79dbaf / #f2bf73 / #ff99a6 | status |
| `danger-strong`, `r1` | #922239, #fbe6e5 | #ffabb5, #492632 | Reject: pale pink with red text |

Every alias is re-declared under `.dark`. Status boxes use `*-tint` (fill) and
`*-line` (border); the active wallet row uses `success-wash`.

## Roles that matter

- **Primary** uses ink on light and paper on dark (`bg-aomi-action-primary text-aomi-action-ink`):
  primary buttons, Send/Sign, the composer arrow. **Tooltips are a neutral
  dark grey** (`tip`) with white ink in both themes, never blue.
- **Borders are their own hairline** (`border-aomi-border`). Never use `g1` for a
  border: in dark mode it disappears on filled rows.
- **Navigation** uses b2 and blue ink for the current destination (`aomi-nav-row`).
  **Composer menus** use b2 for selection with an accent checkmark for the chosen model or policy.
  Hover uses g1-soft, or g2 on controls already filled with grey.
- **Backdrop**: `bg-aomi-backdrop backdrop-blur-aomi` behind every modal, sheet
  and drawer (30% black light, 55% dark, 3 px blur). A confirm inside a sheet
  adds none.

## Corners

`rounded-check` 4 (checkboxes) · `rounded-chip` 8 (tags, pills, small buttons,
thread rows) · `rounded-control` 10 (inputs, tabs, menu rows)
· `rounded-pill` (action buttons and segmented controls) ·
`rounded-account` 12 (sidebar account trigger) · `rounded-card` 16 (cards,
menus, Build panels, chat composer) · `rounded-shell` 24 (modals,
sheets, the activity panel, Build composer) · `rounded-full` (package chips,
avatars, switches). No bare `rounded`, `rounded-md`, `rounded-lg` or
`rounded-[…]`.

## Type

PT Serif sets the display, page and panel titles, page section headings and user messages. Geist sets instructions and controls. Geist Mono sets amounts, addresses, hashes, fees and times.

| Role | Size | Use |
| --- | --- | --- |
| `type-display` | 30 serif | the welcome title only |
| `type-amount` | 32 mono | hero amounts |
| `type-title-page` | 24 | full pages: Build pages, the Settings page title |
| `type-title` | 20 | inside Chat panels and modals |
| `type-section-page` | 18 | a section on a page |
| `type-section` | 15 | a section inside the activity panel or a modal |
| `type-body` | 15/23 | chat messages |
| `type-row` | 14/20 | row labels, nav rows |
| `type-control` | 13/18 | buttons, tabs, inputs |
| `type-meta` | 13/16 | supporting text |
| `type-label` | 11/16 | pills, tags, small labels |
| `type-address` | 11.5 mono | addresses, hashes |
| `type-eyebrow` | 11 caps | group labels |

The title rule: **24 on a full page, 20 inside a panel or modal.** Fields keep
16 px below `md` so iOS does not zoom.

## Space, elevation, layers, focus, motion

- Spacing: Tailwind's 4 px scale; `aomi-section-stack` (24 between sections),
  `aomi-section-body` (16 under a heading), `aomi-row-padding` (12 × 16).
  Controls are 32 px (`--aomi-control-h`), small ones 28.
- Elevation: `shadow-lift` (resting controls), `shadow-popover` (menus,
  pickers), `shadow-modal` (modals, sheets).
- Layers, one scale: `z-window` 70 (Settings, Library, full-page views and
  the host's portal for them), `z-modal` 80 (dialogs, sheets and confirms,
  including those opened from a window), `z-popover` 90 (menus, selects and
  tooltips above both), `z-toast` 100. A layer opened from inside another
  takes a higher layer, never the same one: equal z-index falls back to DOM
  order, and portalled overlays are not in opening order. Third-party wallet
  modals (Para, Privy, WalletConnect) set their own, above ours. No numeric
  inline `zIndex`. Small local stacking (`z-10` inside a card) is fine.
- Focus: one 2 px `aomi-ring` outline with a 2 px offset, set by the base
  rule. Text fields use a 1 px `aomi-field-ring` on the field or its wrapper.
  Chat uses the field ring on its raised composer. Build raises its composer shadow on focus.
- Motion: `duration-fast` 120, `duration-base` 180, `duration-slow` 240, one
  curve `ease-aomi`. Loops: `--aomi-loop-pulse` 2 s, `--aomi-loop-progress`
  1.3 s, `--aomi-loop-working` 3.4 s, `--aomi-loop-spin` 0.9 s; stagger
  `--aomi-stagger` 150 ms. All loops stop under reduced motion.
  Exceptions: the trace choreography (`trace-motion.tsx`, `working-trace.tsx`),
  the welcome marquee, and Motion (JS) delays in seconds.

## Icons

Phosphor Regular from `src/icons/ui-icons.ts` (`@aomi-labs/widget/icons` in
Portal and Build), one export per glyph. Add a glyph there; never import
`lucide-react`. Size icons with `size-3` … `size-6` (or a parent's
`[&_svg]:size-*`), never `size-[Npx]`. Phosphor's default size is `1em`.
Wallet, chain and provider logos come from the brand maps.

## Shared controls (`@aomi-labs/widget/controls`)

- `NavigationTab`: navigation tabs and filter toggles (b2 when selected, 4 px
  gap).
- `Segmented`: a 2–4 option switch (white segment on the g1 track).
- Dropdowns, two kinds: `PillDropdown` for compact filters and pick-one menus;
  a control-styled select for form fields. Both open on `aomi-menu-panel`
  with `aomi-menu-row`s.
- `StatusPill` for states (tone from `statusTone`), `Tag` for plain labels,
  Build's `NameChip` for names (agents, channels). All borderless.
- `dataTable`: tables with the plain grey header. `EmptyState`: empty lists
  and pages. `AomiButton` / `aomiButton`: every action.
- Build's `PageHeader`: the one header block on every Build page.
- Sidebar recipes: `sidebarHeaderClass`, `sidebarNewClass`, `sidebarRowClass`,
  `sidebarGroupLabelClass`, `sidebarFooterClass`, `accountCardClass`. Chat and
  Build draw the same header, New row, rows, labels and account card from them.

## The guard

```sh
pnpm run check:design-tokens   # node scripts/check-design-tokens.mjs --stale
```

It scans non-test files in `packages/widget/src`, `apps/portal/src` and
`apps/build/src`. It fails on `#hex` and `rgb(` colours, `text-[Npx]` and named
text sizes, `rounded-[`, bare `rounded`/`rounded-md`/`rounded-lg`, `shadow-[`,
`z-[`, `duration-[`, token opacity (`aomi-*/NN`) and `lucide-react` imports.
Comments do not count. CI runs it in the Packages job.

Exceptions go in `scripts/design-tokens-allowlist.json`, one entry per file
with the rules it may break and a reason: brand marks, the iOS 16 px fields,
the trace choreography, local stacking and the unused shadcn primitives.
`--stale` also fails on entries that no longer match anything.
