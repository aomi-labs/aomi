"use client";

import type { ReactNode } from "react";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { aomiButton } from "./button";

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

/** The line over one part of a ledger. */
export const LedgerGroup = ({ children }: { children: ReactNode }) => (
  <h3 className="type-meta text-aomi-muted border-aomi-border-soft flex items-center gap-1.5 border-b pt-5 pb-2 font-medium first-of-type:pt-3">
    {children}
  </h3>
);

export function LedgerRow({
  mark,
  name,
  description,
  detail,
  cells,
  end,
  action,
  open,
}: {
  mark: ReactNode;
  name: string;
  description: ReactNode;
  detail?: ReactNode;
  cells: ReactNode[];
  end: ReactNode;
  /** A shortcut that takes the caret's place under a mouse. Touch opens the row. */
  action?: { label: string; icon: ReactNode; run: () => void };
  /** Left out, the row only reads. */
  open?: () => void;
}) {
  const className = cn(
    cells.length > 1 ? ledgerTable.columns : ledgerTable.three,
    ledgerTable.row,
  );
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        {mark}
        <span className="min-w-0">
          <span className="type-row text-aomi-fg block truncate font-medium">
            {name}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            {description}
          </span>
          {detail && (
            <span className="block truncate @[36rem]:hidden">{detail}</span>
          )}
        </span>
      </span>
      {cells.map((cell, i) => (
        <span
          key={i}
          className="hidden items-center gap-1.5 tabular-nums @[36rem]:flex"
        >
          {cell}
        </span>
      ))}
      <span className="flex items-center justify-end gap-2">
        {end}
        {open ? (
          <CaretRightIcon
            size={14}
            className={cn(
              "shrink-0 transition-[translate,opacity] motion-reduce:transition-none [button:hover>span>&]:translate-x-0.5",
              action &&
                "[@media(hover:hover)]:group-focus-within:opacity-0 [@media(hover:hover)]:group-hover:opacity-0",
            )}
          />
        ) : null}
      </span>
    </>
  );
  if (!open)
    return (
      <div className={cn(className, "hover:before:opacity-0")}>{content}</div>
    );
  const row = (
    <button type="button" onClick={open} className={className}>
      {content}
    </button>
  );
  if (!action) return row;
  return (
    <div className="group relative">
      {row}
      <button
        type="button"
        aria-label={action.label}
        title={action.label}
        onClick={action.run}
        className={cn(
          aomiButton({ variant: "secondary", size: "icon-sm" }),
          "absolute top-1/2 -right-1.5 hidden -translate-y-1/2 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:hover)]:inline-flex",
        )}
      >
        {action.icon}
      </button>
    </div>
  );
}
