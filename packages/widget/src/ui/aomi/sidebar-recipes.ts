/**
 * The sidebar's shared recipes, used by Chat's thread list and Build's
 * console sidebar so both draw the same header, rows, group labels, New
 * button and account row. Both sidebars are 252 px wide and list their rows
 * in an 8 px (`px-2`) column.
 */

/** The wordmark row at the top: 24 px above and to the left, 20 px down to
 * the New row. */
export const sidebarHeaderClass =
  "flex shrink-0 items-center justify-between pb-5 pl-6 pr-2 pt-6";

/** A sidebar row (the shared nav row: warm gray hover and selection);
 * `data-active` marks the current one. */
export const sidebarRowClass =
  "aomi-sidebar-row rounded-chip transition-colors focus-visible:-outline-offset-2";

/** "New chat" / "New": a borderless row with a leading plus. */
export const sidebarNewClass =
  "aomi-sidebar-row rounded-chip text-aomi-fg flex items-center justify-start gap-2 px-3 md:h-8 max-md:py-[9px] text-start type-row transition-colors";

/** A group label over a run of rows ("Today", "Activity"); callers add the
 * space above it. */
export const sidebarGroupLabelClass =
  "text-aomi-muted px-3 pb-1 type-meta font-medium";

/** The foot of the sidebar that holds the account row. */
export const sidebarFooterClass = "border-aomi-border mx-3 shrink-0 border-t pb-4 pt-2";

/** The account row at the foot of the sidebar. */
export const accountCardClass =
  "aomi-sidebar-row text-aomi-fg rounded-chip p-2 grayscale transition-colors";
