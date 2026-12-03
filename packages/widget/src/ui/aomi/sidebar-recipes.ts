/**
 * The sidebar's shared recipes, used by Chat's thread list and Build's
 * console sidebar so both draw the same header, rows, group labels, New
 * button and account card. Both sidebars are 252 px wide and list their rows
 * in an 8 px (`px-2`) column.
 */

/** The wordmark row at the top: 24 px above and to the left, 20 px down to
 * the New row. */
export const sidebarHeaderClass =
  "flex shrink-0 items-center justify-between pb-5 pl-6 pr-2 pt-6";

/** A sidebar row (the shared nav row: grey hover, pale blue selection);
 * `data-active` marks the current one. */
export const sidebarRowClass =
  "aomi-nav-row rounded-chip transition-colors focus-visible:outline-none";

/** "New chat" / "New": a borderless row with a leading plus. */
export const sidebarNewClass =
  "aomi-nav-row rounded-chip text-aomi-fg flex items-center justify-start gap-2 px-3 py-[9px] text-start type-row transition-colors";

/** A group label over a run of rows ("Today", "Activity"); callers add the
 * space above it. */
export const sidebarGroupLabelClass =
  "text-aomi-muted px-4 pb-2 type-meta font-medium";

/** The foot of the sidebar that holds the account card. */
export const sidebarFooterClass = "shrink-0 px-5 pb-6 pt-3";

/** The account card at the foot of the sidebar. */
export const accountCardClass =
  "border-aomi-border bg-aomi-raised text-aomi-fg hover:border-aomi-muted-soft shadow-lift rounded-card border p-2 transition-colors";
