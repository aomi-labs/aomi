/**
 * One table recipe for Chat and Build: a card frame with a hairline, the
 * plain grey header (the Packages list header), hairlines between rows and
 * the shared row padding. Works on a native `<table>` and on grid rows.
 *
 *   <div className={dataTable.frame}>
 *     <table className={dataTable.table}>
 *       <thead className={dataTable.head}><tr><th className={dataTable.th}>…
 *       <tbody className={dataTable.body}><tr className={dataTable.row}>
 *         <td className={dataTable.td}>…
 *
 * Grid tables use `head` + `headRow` on the header row and `row` + `cell`
 * padding on each row.
 */
export const dataTable = {
  /** The card around a table; scrolls sideways when the table is wider. */
  frame:
    "border-aomi-border bg-aomi-raised rounded-card overflow-x-auto border",
  table: "w-full border-collapse text-left type-meta",
  /** The header band: plain grey, labels one step darker than muted. */
  head: "bg-aomi-surface text-aomi-muted-strong type-meta font-medium",
  /** A header cell (or a grid header row's horizontal padding). */
  th: "h-9 whitespace-nowrap px-4 text-left align-middle font-medium",
  /** A grid header row: `head` + this. */
  headRow: "flex h-9 items-center gap-4 px-4",
  /** The body: a hairline under the header and between rows. */
  body: "divide-aomi-border border-aomi-border divide-y border-t",
  row: "transition-colors",
  /** A row that opens or links somewhere. */
  rowInteractive: "hover:bg-aomi-hover cursor-pointer transition-colors",
  td: "aomi-row-padding align-middle",
  /** A day or group label between rows. */
  group: "bg-aomi-surface text-aomi-muted-strong px-4 py-1.5 type-meta font-medium",
} as const;
