/** Borderless responsive ledgers. Dense tables with a header band use dataTable. */
export const ledgerTable = {
  columns:
    "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 @[36rem]:grid-cols-[1.4fr_1fr_0.85fr_0.9fr]",
  /** The same end columns with one fewer in the middle. */
  three:
    "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 @[36rem]:grid-cols-[2.4fr_0.85fr_0.9fr]",
  head: "text-aomi-muted type-meta @[36rem]:grid hidden pb-2",
  row: "border-aomi-border-soft type-meta text-aomi-muted before:rounded-control before:bg-aomi-fg relative isolate border-b py-3.5 text-left before:absolute before:-inset-x-2 before:inset-y-0.5 before:-z-10 before:opacity-0 before:transition-opacity hover:before:opacity-[0.035] motion-reduce:before:transition-none",
} as const;
