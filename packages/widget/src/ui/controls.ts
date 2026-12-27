// Shared controls for Chat and Build (`@aomi-labs/widget/controls`). Which to
// use where:
// - Tabs: `SectionTabs` switches a page or popup between its parts (the
//   underline); `Segmented` only sets a value of 2–4 options.
// - Under a page's title: `PageBar`, tabs left, `PageTools` right (search,
//   filters, Clear, view). No page lays these out itself.
// - Fields: `fieldClass` under a `FormField` label, `Check` for a checkbox or
//   radio, `SearchField` in a popup or a card.
// - Messages: `Notice`, with `onRetry` for a failed load.
// - Delete, revoke, remove: `useConfirmDialog` with `tone: "danger"`.
// - Dropdowns: `Menu`, always. `look="pill"` in a toolbar, `"field"` in a form.
//   `MenuRow` is one row, for a panel that holds more than a list.
// - Labels: `StatusPill` for states (word and tone from `STATES`) and kinds,
//   `Chip` for a picked value.
// - Values: `format*`, `shortAddress`, `ago`, `plural`; no other formatter.
// - Tables: `dataTable`. One number over time: `Spark`. Empty lists and pages: `EmptyState`.
export {
  Menu,
  MenuDivider,
  MenuLabel,
  MenuRow,
  MenuCaret,
  MenuRowBody,
  menuRowClass,
  type MenuGroup,
  type MenuOption,
  type MenuProps,
} from "./aomi/menu";
export { NavigationTab, navigationTabClass } from "./aomi/navigation-tab";
export { SectionTabs } from "./aomi/section-tabs";
export { PageBar, PageTools } from "./aomi/page-bar";
export { Check } from "./aomi/check";
export { fieldClass, fieldLabel, FormField } from "./aomi/form-field";
export { SearchField } from "./aomi/search-field";
export { HelpHint } from "./aomi/section-header";
export {
  LoadingLine,
  LoadingPane,
  LoadingRows,
  SkeletonRow,
} from "./aomi/loading-pane";
export { RowCaret } from "./aomi/action-row";
export { Disclosure, Fold, FoldCaret } from "./aomi/fold";
export { LiveRows } from "./aomi/live-rows";
export { MarkerGroup, usePageFade } from "./aomi/motion";
export { RollingNumber } from "./aomi/rolling-number";
export { Notice } from "./aomi/notice";
export { ConfirmDialog, useConfirmDialog } from "./aomi/confirm-dialog";
export { Segmented, type SegmentedOption } from "./aomi/segmented";
export { aomiButton, AomiButton } from "./aomi/button";
export { StatusPill, Chip, type StatusTone } from "./aomi/status-pill";
export { STATES, transactionState, type StateLabel } from "./aomi/states";
export { CopyButton } from "./aomi/copy-button";
export { EmptyState } from "./aomi/empty-state";
export { dataTable } from "./aomi/data-table";
export { Spark } from "./aomi/spark";
export { Switch } from "./aomi/switch";
export * from "@/lib/format";
export {
  SidebarMarker,
  sidebarRowClass,
  sidebarNewClass,
  sidebarHeaderClass,
  sidebarGroupLabelClass,
  sidebarFooterClass,
  accountCardClass,
} from "./aomi/sidebar-recipes";
