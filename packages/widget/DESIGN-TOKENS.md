# Design tokens: Chat and Build

Chat (widget, Portal) and Build use one token set. Colour, corner, shadow,
layer and motion literals live only in `design-tokens.css`.
`src/themes/default.css` maps the `aomi-*` roles onto them and defines the
utilities. Components use roles and utilities, never palette names or literals.
`pnpm run check:design-tokens` enforces this (see the end of this page).

## Palette

| Name                             | Light                       | Dark                        | Used for                                                                  |
| -------------------------------- | --------------------------- | --------------------------- | ------------------------------------------------------------------------- |
| `g0`                             | #fafafa                     | #202020                     | `well` for sidebars, the Chat input and transaction steps                 |
| `g1`                             | #f3f3f3                     | #2a2a2a                     | `surface` and `surface-2` for bands, bubbles, secondary actions and tags  |
| `g1-soft`                        | #f7f7f7                     | #242424                     | `hover` for rows and icon buttons                                         |
| `g2`                             | #e5e5e5                     | #353535                     | `fill-hover` for controls with a gray fill                                |
| `line`                           | #e5e5e5                     | #353535                     | `border` for hairlines and dividers                                       |
| `g3`                             | #666666                     | #a3a3a3                     | `muted` for secondary text                                                |
| `g4`                             | #191919                     | #ececec                     | `action-primary` for the main action                                      |
| `b2`                             | #e5edf4                     | #28354a                     | `accent-subtle` for selected rows                                         |
| `sky-strong`                     | #416cac                     | #92b8ec                     | `accent-strong` for links, mentions, selection, switches and verification |
| `sky`                            | #5288c2                     | #7facd6                     | `accent` for progress and charts                                          |
| `tip`                            | #333333                     | #454545                     | `tooltip`: every tooltip fill, white ink                                  |
| `success` / `warning` / `danger` | #1f8558 / #d9982b / #d2495b | #35b37b / #d9982b / #e2687a | status                                                                    |
| `danger-strong`, `r1`            | #b8394a, #fae5e7            | #c34255, #49262c            | Reject: pale pink with red text                                           |

Every alias is re-declared under `.dark`. Status boxes use `*-tint` (fill) and
`*-line` (border); the active wallet row uses `success-wash`.

## Roles that matter

- **Primary** is soft black (`bg-aomi-action-primary text-aomi-action-ink`):
  primary buttons, Send/Sign, the composer arrow. **Tooltips are a neutral
  dark grey** (`tip`) with white ink in both themes, never blue.
- **Borders are their own hairline** (`border-aomi-border`). Never use `g1` for a
  border: in dark mode it disappears on filled rows.
- **Navigation** uses b2 and blue ink for the current destination (`aomi-nav-row`).
  **Dropdowns** use a neutral checkmark for the chosen option (`aomi-menu-row`).
  Hover uses g1-soft, or g2 on controls already filled with grey.
- **Backdrop**: `bg-aomi-backdrop backdrop-blur-aomi` behind every modal, sheet
  and drawer (30% black light, 55% dark, 3 px blur). A popup
  over another adds none: its shadow (`--aomi-shadow-stacked`) lifts it.

## Corners

`rounded-check` 4 (checkboxes) · `rounded-chip` 8 (tags, pills, small buttons,
thread rows) · `rounded-control` 10 (buttons, inputs, tabs, menu rows) ·
`rounded-account` 12 (sidebar account trigger) · `rounded-card` 16 (cards,
menus, Build panels, chat composer) · `rounded-shell` 24 (modals,
sheets, the activity panel, Build composer) · `rounded-full` (package chips,
avatars, switches). No bare `rounded`, `rounded-md`, `rounded-lg` or
`rounded-[…]`.

## Type

Thirteen `type-*` roles, no raw sizes:

| Role                | Size      | Use                                              |
| ------------------- | --------- | ------------------------------------------------ |
| `type-display`      | 30 serif  | the welcome title only                           |
| `type-amount`       | 32        | hero amounts, in the text font                   |
| `type-title-page`   | 24        | full pages: Build pages, the Settings page title |
| `type-title`        | 20        | inside Chat panels and modals                    |
| `type-section-page` | 18        | a section on a page                              |
| `type-section`      | 15        | a section inside the activity panel or a modal   |
| `type-body`         | 15/23     | chat messages                                    |
| `type-row`          | 14/20     | row labels, nav rows                             |
| `type-control`      | 13/18     | buttons, tabs, inputs                            |
| `type-meta`         | 13/16     | supporting text                                  |
| `type-label`        | 11/16     | pills, tags, small labels                        |
| `type-address`      | 11.5 mono | addresses, hashes                                |
| `type-eyebrow`      | 11 caps   | group labels                                     |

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
  modals (Privy, WalletConnect) set their own, above ours. No numeric
  inline `zIndex`. Small local stacking (`z-10` inside a card) is fine.
- Focus: one 2 px `aomi-ring` outline with a 2 px offset, set by the base
  rule. Text fields use a 1 px `aomi-field-ring` on the field or its wrapper.
  Chat and Build composers keep their neutral border and raise the shadow on focus.
- Motion: `duration-fast` 120, `duration-base` 180, `duration-slow` 240, one
  curve `ease-aomi`. Loops: `--aomi-loop-pulse` 2 s, `--aomi-loop-progress`
  1.3 s, `--aomi-loop-working` 3.4 s, `--aomi-loop-spin` 0.9 s; stagger
  `--aomi-stagger` 150 ms; a line drawing itself `--aomi-draw` 0.8 s. All of it
  stops under reduced motion. Exceptions: the trace choreography
  (`trace-motion.tsx`, `working-trace.tsx`) and the welcome marquee.
- One part per kind of movement, in `src/ui/aomi`. `Marker` in a `MarkerGroup`:
  the background or line behind the current item slides to the next one (tabs,
  segmented controls, sidebar rows). `Fold`, `FoldCaret`, `Disclosure`:
  everything that opens in place. `LiveRows`: rows that arrive or leave make
  room. `RollingNumber`: a balance or count that changes while you look; numbers
  in tables stay still. `LoadingRows` / `loadingIn` / `FadeNext`: skeletons wait
  a moment before they show, and what replaces them fades in. `liftIn`, `dimIn`,
  `LiftOut`: popups. `usePageFade`: the page under a changed address.
  `aui-draw`: a chart line, once.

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
- `Menu`: every dropdown, picker and action menu. The trigger is a grey pill
  (`look="field"` in a form, `raised` on grey, `ghost` for icons); rows are a
  mark, a name, an optional grey line and a tick. `search` adds a plain search
  line at the top. Never a native `<select>`.
- `PageBar`: the line under a page's title. `SectionTabs` left; `PageTools`
  right with search (an icon that opens, or `/`; Build drops it under eight rows), filter pills, Clear while
  something is filtered, then view options. A phone gives the tools their own line.
- `SearchField`: a search box in a popup or a card (round, grey, 32 px).
- `SectionTabs`: tabs that switch a page's content. `NewCount`: how many new
  things a tab or sidebar row holds; nothing at zero.
- A row that opens ends in a muted caret: `RowCaret` for another place,
  `FoldCaret` in place. A row's own buttons come after it.
- `ModalShell` windows on a phone: Settings shows its sections as a list, then
  one section with a back arrow and its title.
- `AomiSheet`, `SheetHeader`, `sheetBody`, `SheetFooter`: every popup. `size` is
  small (422 px, the default), medium (600 px: Workflows, Hidden tokens) or large (800 px:
  Token, Position); medium and large fill a phone. Never set a width or height at the call site.
  Footer buttons are 40 px, the main action last. It fills the row in a small popup; wider ones align right. `ConfirmDialog` for a
  yes/no question.
- `FormField` + `fieldClass`: a grey label over a 40 px grey field, with its
  hint or error below. `Check`: every checkbox and radio.
- `Notice`: every error, warning and note, with "Try again" where it applies.
- `StatusPill` for states (word and tone from `STATES`, one per state) and plain labels, `Chip` for
  values (a token, an amount; `round` for a network), Build's `NameChip` for names. All borderless.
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
`z-[`, `duration-[`, token opacity (`aomi-*/NN`), `lucide-react` imports, and a
native `<select>` or checkbox (use `Menu` and `Check`).
Comments do not count. CI runs it in the Packages job.

Exceptions go in `scripts/design-tokens-allowlist.json`, one entry per file
with the rules it may break and a reason: brand marks, the iOS 16 px fields,
the trace choreography and local stacking.
`--stale` also fails on entries that no longer match anything.
