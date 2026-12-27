import { Marker } from "./motion";

/**
 * The sidebar's shared recipes, used by Chat's thread list and Build's
 * console sidebar so both draw the same header, rows, group labels, New
 * button and account row. Both sidebars are 252 px wide and list their rows
 * in an 8 px (`px-2`) column.
 */

/** The wordmark row at the top: 24 px above, 20 px down to
 * the New row. */
export const sidebarHeaderClass =
  "flex shrink-0 items-center justify-between pb-5 pl-5 pr-2 pt-6";

/** A sidebar row, warm grey on hover and deeper when selected;
 * `data-active` marks the current one. */
export const sidebarRowClass =
  "aomi-sidebar-row rounded-chip relative transition-colors focus-visible:-outline-offset-2";

/** The current row's fill, first in the row; it slides from the row before.
 * The rows share a `MarkerGroup` in an `isolate` box. */
export const SidebarMarker = () => (
  <Marker className="rounded-chip bg-[var(--aomi-sidebar-selected)]" />
);

/** "New chat" / "New": a borderless row with a leading plus. */
export const sidebarNewClass =
  "aomi-sidebar-row rounded-chip text-aomi-fg relative flex items-center justify-start gap-2 px-3 text-start type-row transition-colors max-md:py-[9px] md:h-8";

/** A group label over a run of rows ("Today", "Activity"); callers add the
 * space above it. */
export const sidebarGroupLabelClass =
  "text-aomi-muted px-3 pb-1 type-meta font-medium";

/** The foot of the sidebar that holds the account row. */
export const sidebarFooterClass =
  "border-aomi-border mx-3 shrink-0 border-t pb-4 pt-2";

/** The account row at the foot of the sidebar. */
export const accountCardClass =
  "aomi-sidebar-row aria-expanded:bg-[var(--aomi-sidebar-hover)] text-aomi-fg rounded-chip p-2 transition-colors";
