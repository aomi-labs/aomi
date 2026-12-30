"use client";

import { cn } from "@/lib/cn";
import { sheetBody, SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { SheetPage } from "@/ui/aomi/sheet-stack";
import { Disclosure as FoldLine } from "@/ui/aomi/fold";

/** A row that opens something. Its hover fill hangs outside the sheet's two
 * edges, so its text lines up with everything above and below. */
export const rowButton =
  "aomi-menu-row -mx-2 flex w-[calc(100%+1rem)] items-center gap-3 px-2 py-2 text-left";

/** A named part of a sheet. */
export function Section({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="type-meta text-aomi-muted mb-1">{label}</h3>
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

/** Text cut to three lines, with a button for the rest when there is more. */
export function ClampedText({ children }: { children: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    // Opened, nothing is cut. The button stays, to close it again.
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [children, open]);
  return (
    <>
      <p
        ref={ref}
        className={cn(
          "font-normal whitespace-pre-wrap",
          !open && "line-clamp-3",
        )}
      >
        {children}
      </p>
      {cut && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="type-meta text-aomi-accent-strong focus-visible:ring-aomi-ring rounded-control mt-2 font-medium outline-none focus-visible:ring-2"
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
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

/** `Fact` lines as one ruled table. */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <div className="divide-aomi-border-soft *:type-row divide-y *:min-h-10 *:font-normal empty:hidden">
      {children}
    </div>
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
  children,
  expanded,
}: {
  title: ReactNode;
  children: ReactNode;
  expanded?: boolean;
}) {
  return (
    <FoldLine
      title={<span className="flex-1">{title}</span>}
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
