// Shared controls for Chat and Build (`@aomi-labs/widget/controls`). Which to
// use where:
// - Tabs: `NavigationTab` for navigation-style tabs and filter toggles
//   (selected is the pale blue nav row); `Segmented` for a 2–4 option switch
//   (selected is the chip on the grey track).
// - Dropdowns: `PillDropdown` for compact filters and pick-one menus; form
//   fields keep a control-styled select on the same `aomi-menu-panel` and
//   `aomi-menu-row`s.
// - Status: `StatusPill` for states (tone from `statusTone`), `Tag` for
//   plain labels. Both borderless.
// - Tables: `dataTable`. Empty lists and pages: `EmptyState`.
export { PillDropdown, type PillDropdownOption } from "./aomi/pill-dropdown";
export { NavigationTab, navigationTabClass } from "./aomi/navigation-tab";
export { Segmented, type SegmentedOption } from "./aomi/segmented";
export { aomiButton, AomiButton } from "./aomi/button";
export {
  StatusPill,
  Tag,
  statusTone,
  type StatusTone,
} from "./aomi/status-pill";
export { EmptyState } from "./aomi/empty-state";
export { dataTable } from "./aomi/data-table";
export {
  sidebarRowClass,
  sidebarNewClass,
  sidebarHeaderClass,
  sidebarGroupLabelClass,
  sidebarFooterClass,
  accountCardClass,
} from "./aomi/sidebar-recipes";
