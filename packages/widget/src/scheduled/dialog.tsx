"use client";

import { cn } from "@/lib/cn";
import { sheetBody, SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import { type ReactNode } from "react";
import { CaretRightIcon, CheckIcon } from "@/icons/ui-icons";
import { SheetPage } from "@/ui/aomi/sheet-stack";
import { Disclosure as FoldLine } from "@/ui/aomi/fold";

/** A ruled list of `OpenRow`s and lines like them. */
export function Rows({ children }: { children: ReactNode }) {
  return <div className="divide-aomi-border-soft divide-y">{children}</div>;
}

/** A line that opens something: what it is, a line under it and its state.
 * Its hover fill hangs outside the sheet's two edges, so its text lines up
 * with everything above and below. */
export function OpenRow({
  title,
  detail,
  state,
  current,
  select,
}: {
  title: ReactNode;
  detail?: ReactNode;
  state?: ReactNode;
  /** The one already open, in a list to pick from. */
  current?: boolean;
  select: () => void;
}) {
  return (
    <div>
      <button
        type="button"
        aria-current={current}
        onClick={select}
        className="aomi-menu-row -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-2.5 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 font-medium [overflow-wrap:anywhere]">
            {title}
          </span>
          {detail && (
            <span className="type-meta text-aomi-muted mt-0.5 block">
              {detail}
            </span>
          )}
        </span>
        {state}
        {current ? (
          <CheckIcon size={14} className="shrink-0" />
        ) : (
          <CaretRightIcon size={14} className="text-aomi-muted shrink-0" />
        )}
      </button>
    </div>
  );
}

/** The one thing to notice in a sheet, on its own surface. It opens. */
export function OpenCard({
  children,
  select,
}: {
  children: ReactNode;
  select: () => void;
}) {
  return (
    <button
      type="button"
      onClick={select}
      className="bg-aomi-surface-2 hover:bg-aomi-hover focus-visible:ring-aomi-ring rounded-card flex w-full shrink-0 items-center gap-3 p-4 text-left outline-none focus-visible:ring-2"
    >
      <span className="min-w-0 flex-1">{children}</span>
      <CaretRightIcon size={14} className="text-aomi-muted shrink-0" />
    </button>
  );
}

/** A named part of a sheet, with a link to the rest when it shows only some. */
export function Section({
  label,
  all,
  children,
}: {
  label: string;
  all?: { count: number; open: () => void };
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="type-meta text-aomi-muted">{label}</h3>
        {all && (
          <button
            type="button"
            className="type-meta text-aomi-muted hover:text-aomi-fg focus-visible:ring-aomi-ring rounded-control inline-flex items-center gap-1 outline-none focus-visible:ring-2"
            onClick={all.open}
          >
            All {all.count} <CaretRightIcon size={12} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** What a schedule or run does, with an optional line below it. */
export function Statement({
  children,
  detail,
}: {
  children: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <>
      <div className="type-body font-medium [overflow-wrap:anywhere]">
        {children}
      </div>
      {detail && <p className="text-aomi-muted mt-0.5">{detail}</p>}
    </>
  );
}

/** What starts it, then what it does: the item's substance on one surface. */
export function Plan({ children }: { children: ReactNode }) {
  return (
    <div className="bg-aomi-surface-2 rounded-card flex shrink-0 flex-col gap-4 p-4">
      {children}
    </div>
  );
}

export function PlanStep({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <section className="flex min-w-0 gap-3">
      <span aria-hidden className="text-aomi-muted shrink-0 [&>svg]:size-4">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className="type-meta text-aomi-muted mb-1">{label}</h3>
        {children}
      </div>
    </section>
  );
}

/** The sheet's closing list of `Disclosure` rows, down to its bottom edge. */
export function Folds({ children }: { children: ReactNode }) {
  return (
    <div className="border-aomi-border divide-aomi-border -mb-5 divide-y border-t empty:hidden">
      {children}
    </div>
  );
}

export const foldRow =
  "type-row flex min-h-12 w-full items-center gap-2 text-left font-medium";

export function Disclosure({
  title,
  hint,
  children,
  expanded,
}: {
  title: ReactNode;
  /** Beside the caret: how much is inside. */
  hint?: ReactNode;
  children: ReactNode;
  expanded?: boolean;
}) {
  return (
    <FoldLine
      title={
        <>
          <span className="flex-1">{title}</span>
          {hint && <span className="text-aomi-muted font-normal">{hint}</span>}
        </>
      }
      defaultOpen={expanded}
      className={foldRow}
    >
      <div className="grid grid-cols-1 gap-3 pb-5">{children}</div>
    </FoldLine>
  );
}

export function ConditionProgram({ program }: { program: string }) {
  return (
    <pre className="bg-aomi-surface-2 type-meta rounded-control p-3 font-mono break-words whitespace-pre-wrap">
      {program}
    </pre>
  );
}

export function Dialog({
  title,
  description,
  leading,
  menu,
  depth = 0,
  children,
  actions,
  close,
}: {
  title: string;
  description: ReactNode;
  leading?: ReactNode;
  menu?: ReactNode;
  depth?: number;
  children: ReactNode;
  actions?: ReactNode;
  close: () => void;
}) {
  return (
    <SheetPage depth={depth}>
      <SheetHeader
        title={title}
        description={description}
        mark={leading}
        actions={menu}
        onClose={close}
      />
      <div className={cn(sheetBody, "type-row font-normal")}>{children}</div>
      {actions && <SheetFooter>{actions}</SheetFooter>}
    </SheetPage>
  );
}
