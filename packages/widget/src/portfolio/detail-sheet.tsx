"use client";

import { SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { CaretLeftIcon, ChatCircleIcon, InfoIcon } from "@/icons/ui-icons";
import { useScrollEdges } from "@/lib/use-scroll-edges";
import { AomiButton } from "@/ui/aomi/button";
import { Disclosure } from "@/ui/aomi/fold";
import {
  DURATION,
  slideIn,
  still,
  useIsomorphicLayoutEffect,
} from "@/ui/aomi/motion";
import { SheetPage, SheetStack } from "@/ui/aomi/sheet-stack";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/tooltip";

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

/** Names the wallet the first column shows, and leads back to all of them. */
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
      onClick={({ currentTarget }) => {
        // This button goes away; its row in the list takes the focus.
        currentTarget
          .closest("[role=dialog]")
          ?.querySelector<HTMLElement>("[data-picked]")
          ?.focus();
        onBack();
      }}
      aria-label="Back to holdings"
      className="hover:text-aomi-fg rounded-control group relative flex min-w-0 items-center gap-1 transition-colors after:absolute after:-inset-2"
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
  label: ReactNode;
  value: string;
  note?: ReactNode;
  sideLabel?: string;
  side?: ReactNode;
}) {
  return (
    // Its label stands on one line with the other column's first heading.
    <div className="flex items-end justify-between gap-3 md:first:pt-[3px]">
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

/** Two columns from 768px, one below it. With one wallet `picked` the first
 * column shows that wallet at the height the popup already had. */
export function DetailColumns({
  children,
  aside,
  picked,
}: {
  children: ReactNode;
  aside: ReactNode;
  picked?: string;
}) {
  const main = useScrollEdges<HTMLDivElement>(!!picked, picked);
  const side = useScrollEdges<HTMLDivElement>(true);
  const columns = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const shown = useRef(picked);
  const [height, setHeight] = useState(0);
  useIsomorphicLayoutEffect(() => {
    if (shown.current === picked) return;
    shown.current = picked;
    if (page.current && !still()) slideIn(page.current, picked ? 1 : -1);
  }, [picked]);
  useEffect(() => {
    const el = columns.current;
    if (picked || !el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [picked]);
  return (
    <div
      ref={columns}
      style={{ "--height": height + "px" } as CSSProperties}
      className={cn(
        "grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] md:gap-8",
        picked && height && "md:h-(--height) md:grid-rows-[minmax(0,1fr)]",
      )}
    >
      {/* The room at a column's sides keeps focus rings whole. */}
      <div
        ref={main}
        className={cn(
          "-mx-2 flex min-h-0 min-w-0 flex-col px-2",
          picked && "md:overflow-x-hidden md:overflow-y-auto",
        )}
      >
        <div ref={page} className="flex shrink-0 grow flex-col gap-6">
          {children}
        </div>
      </div>
      <div className="border-aomi-border grid min-w-0 max-md:border-t max-md:pt-5 md:border-l md:pl-6">
        <div ref={side} className="min-h-0 md:-mr-2 md:overflow-y-auto md:px-2">
          <div className="flex flex-col gap-6 md:min-h-full">{aside}</div>
        </div>
      </div>
    </div>
  );
}

/** The last line of a column, with more folded behind it. Beside another
 * column what it opens takes no height, so the popup keeps its size and that
 * column scrolls. */
export function MoreDetails({
  title = "More details",
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  const line = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={line}
      className="scroll-mt-8 md:not-in-data-[slot=popover-content]:h-[33px]"
    >
      <Disclosure
        title={title}
        onOpenChange={(open) => {
          if (!open) return;
          window.setTimeout(
            () =>
              line.current?.scrollIntoView?.({
                block: "start",
                behavior: still() ? "auto" : "smooth",
              }),
            DURATION.slow,
          );
        }}
        className="type-meta text-aomi-muted hover:text-aomi-fg min-h-8 justify-between"
      >
        {children}
      </Disclosure>
    </div>
  );
}

/** The facts behind the popup's info button. */
function DetailsButton({ children }: { children: ReactNode }) {
  return (
    <Popover>
      <Tooltip>
        {/* Outermost, so the button carries the popover's state. */}
        <PopoverTrigger asChild>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Details"
              className="aomi-icon-trigger text-aomi-muted data-[state=open]:bg-aomi-hover data-[state=open]:text-aomi-fg size-7"
            >
              <InfoIcon className="size-4.5" />
            </button>
          </TooltipTrigger>
        </PopoverTrigger>
        <TooltipContent>Details</TooltipContent>
      </Tooltip>
      <PopoverContent
        align="end"
        aria-label="Details"
        className="max-h-(--radix-popover-content-available-height) w-74 overflow-y-auto pt-3 pb-2"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

export function DetailSheet({
  kind,
  mark,
  title,
  description,
  details,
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
  /** Facts kept behind an info button. */
  details?: ReactNode;
  /** The one of several wallets that is shown. */
  picked?: string;
  children: ReactNode;
  actions?: ReactNode;
  onAsk?: () => void;
  onClose: () => void;
}) {
  const body = useScrollEdges<HTMLDivElement>(true);
  useEffect(() => {
    // On a phone the list is below what it changes.
    if (picked) body.current?.scrollTo?.({ top: 0 });
  }, [picked, body]);
  return (
    <SheetStack size="large" fullMobile onClose={onClose}>
      <SheetHeader
        onClose={onClose}
        mark={mark}
        title={title}
        description={description}
        actions={details && <DetailsButton>{details}</DetailsButton>}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-clip">
        <SheetPage depth={0}>
          <div
            ref={body}
            data-testid={`portfolio-${kind}-sheet`}
            className="min-h-0 overflow-x-hidden overflow-y-auto px-5 pt-2 pb-5 max-sm:px-4"
          >
            {children}
          </div>
        </SheetPage>
      </div>
      {onAsk && (
        <SheetFooter
          data-testid="portfolio-sheet-actions"
          className="max-sm:gap-1.5 max-sm:px-4 max-sm:[&>button]:flex-1 max-sm:[&>button]:px-3"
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
