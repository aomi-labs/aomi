"use client";

import { SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CaretLeftIcon, ChatCircleIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { SheetPage, SheetStack } from "@/ui/aomi/sheet-stack";

/** A named part of a column. */
export function DetailSection({
  title,
  side,
  className,
  children,
}: {
  title: string;
  side?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className={className}>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h3 className="type-row">{title}</h3>
        {side}
      </div>
      {children}
    </section>
  );
}

export function BackToHoldings({
  onBack,
  children,
}: {
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-page-focus
      onClick={onBack}
      title="Back to holdings"
      aria-label="Back to holdings"
      className="type-meta text-aomi-muted hover:text-aomi-fg rounded-control group -my-1 flex min-h-8 min-w-0 items-center gap-1 self-start transition-colors"
    >
      <CaretLeftIcon
        aria-hidden
        className="size-3.5 shrink-0 transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none"
      />
      {children}
    </button>
  );
}

/** What the popup is about, in one large value, and one figure beside it. */
export function Hero({
  label,
  value,
  note,
  sideLabel,
  side,
}: {
  label: string;
  value: string;
  note?: ReactNode;
  sideLabel?: string;
  side?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="min-w-0">
        <div className="text-aomi-muted type-meta">{label}</div>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
          <span className="type-amount max-sm:type-title-page min-w-0 break-words">
            {value}
          </span>
          {note && (
            <span className="type-meta text-aomi-muted break-words tabular-nums">
              {note}
            </span>
          )}
        </div>
      </div>
      {side && (
        <div className="flex shrink-0 flex-col items-end gap-1 self-stretch text-right">
          <div className="text-aomi-muted type-meta">{sideLabel}</div>
          <div className="type-meta mt-auto tabular-nums md:mb-1">{side}</div>
        </div>
      )}
    </div>
  );
}

/** A small label over its value. */
export function Figure({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <div className="text-aomi-muted type-meta">{label}</div>
      <div className="type-section mt-0.5 break-words tabular-nums">
        {children}
      </div>
    </div>
  );
}

/** Up to three figures under a line, by default at the foot of the first
 * column. One without a value is left out. */
export function Figures({
  items,
  className,
}: {
  items: [string, ReactNode][];
  className?: string;
}) {
  const known = items.filter(([, value]) => value != null);
  if (!known.length) return null;
  return (
    <div
      className={cn(
        "border-aomi-border mt-auto grid grid-cols-3 gap-3 border-t pt-4",
        className,
      )}
    >
      {known.map(([label, value]) => (
        <Figure key={label} label={label}>
          {value}
        </Figure>
      ))}
    </div>
  );
}

/** Two columns from 768px, one below it. */
export function DetailColumns({
  children,
  aside,
}: {
  children: ReactNode;
  aside: ReactNode;
}) {
  return (
    // Tokens and positions open at one height, however little one has to say.
    <div className="grid gap-6 md:min-h-96 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:gap-8">
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
      <div className="border-aomi-border flex min-w-0 flex-col gap-6 max-md:border-t max-md:pt-5 md:border-l md:pl-8">
        {aside}
      </div>
    </div>
  );
}

export function DetailSheet({
  kind,
  mark,
  title,
  description,
  picked,
  children,
  actions,
  onAsk,
  onClose,
}: {
  kind: "token" | "position";
  mark: ReactNode;
  title: ReactNode;
  description: ReactNode;
  /** One of several wallets is open. */
  picked: boolean;
  children: ReactNode;
  actions?: ReactNode;
  onAsk?: () => void;
  onClose: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // The control that takes focus: "Back" at the top, or the row left from.
    body.current
      ?.querySelector("[data-page-focus]")
      ?.scrollIntoView?.({ block: "nearest" });
  }, [picked]);
  return (
    <SheetStack size="large" fullMobile onClose={onClose}>
      <SheetHeader
        onClose={onClose}
        mark={mark}
        title={title}
        description={description}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-clip">
        <SheetPage depth={picked ? 1 : 0}>
          <div
            ref={body}
            data-testid={`portfolio-${kind}-sheet`}
            className="min-h-0 overflow-y-auto px-5 pt-2 pb-5 max-sm:px-4"
          >
            {children}
          </div>
        </SheetPage>
      </div>
      {onAsk && (
        <SheetFooter
          data-testid="portfolio-sheet-actions"
          className="max-sm:gap-1.5 max-sm:px-4 max-sm:[&>button]:px-3"
        >
          {actions}
          <AomiButton variant="primary" onClick={() => onAsk()}>
            <ChatCircleIcon className="size-4" /> Ask Aomi
          </AomiButton>
        </SheetFooter>
      )}
    </SheetStack>
  );
}
