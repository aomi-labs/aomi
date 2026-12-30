"use client";

import { SheetFooter, SheetHeader } from "@/ui/aomi/aomi-sheet";
import { useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CaretLeftIcon, ChatCircleIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { SheetPage, SheetStack } from "@/ui/aomi/sheet-stack";

const WIDE = "(min-width: 768px)";

/** Token and position sheets show two columns here, tabs below it. Read before
 * the first paint, so only one layout ever mounts. */
export function useTwoColumns() {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia?.(WIDE);
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    () => window.matchMedia?.(WIDE).matches ?? false,
    () => false,
  );
}

/** A named part of a column. */
export function DetailSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="type-row mb-1">{title}</h3>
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
      className="type-meta text-aomi-muted hover:text-aomi-fg rounded-control group -my-1 flex min-h-8 min-w-0 items-center gap-1 transition-colors"
    >
      <CaretLeftIcon
        aria-hidden
        className="size-3.5 shrink-0 transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none"
      />
      {children}
    </button>
  );
}

export function DetailBody({
  label,
  value,
  side,
  sideLabel,
  summary,
  children,
  aside,
}: {
  label: string;
  value: string;
  side?: ReactNode;
  sideLabel?: string;
  summary?: ReactNode;
  children: ReactNode;
  /** The right column, when the sheet shows two. */
  aside?: ReactNode;
}) {
  const body = (
    <>
      <div className="text-aomi-muted type-meta flex justify-between gap-2">
        {label}
        {sideLabel && <span>{sideLabel}</span>}
      </div>
      <div className="mb-4 flex flex-col gap-1">
        <div
          className={cn(
            "mt-1 flex flex-wrap gap-x-3 gap-y-1",
            aside ? "items-baseline" : "items-center justify-between",
          )}
        >
          <span className="type-amount max-sm:type-title-page min-w-0 leading-tight! break-words">
            {value}
          </span>
          {side}
        </div>
        {summary}
      </div>
      {children}
    </>
  );
  if (!aside) return body;
  return (
    // Tokens and positions open at one height, however little one has to say.
    <div className="grid min-h-96 grid-cols-[minmax(0,1fr)_minmax(0,20rem)] gap-8">
      <div className="flex flex-col">{body}</div>
      <div className="border-aomi-border flex flex-col gap-5 border-l pl-8">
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
  wallet,
  children,
  actions,
  onAsk,
  onClose,
}: {
  kind: "token" | "position";
  mark: ReactNode;
  title: ReactNode;
  description: ReactNode;
  wallet: boolean;
  children: ReactNode;
  actions?: ReactNode;
  onAsk?: () => void;
  onClose: () => void;
}) {
  const wide = useTwoColumns();
  return (
    <SheetStack size="large" fullMobile onClose={onClose}>
      <SheetHeader
        onClose={onClose}
        mark={mark}
        title={title}
        description={description}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-clip">
        <SheetPage depth={wallet ? 1 : 0}>
          <div
            // Tabs start over for each wallet. Columns keep the chart and its span.
            key={String(!wide && wallet)}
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
