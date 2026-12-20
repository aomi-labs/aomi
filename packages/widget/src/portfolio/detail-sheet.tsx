"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useIsPresent,
  useReducedMotion,
} from "motion/react";
import { cn } from "@/lib/cn";
import { CaretLeftIcon, ChatCircleIcon } from "@/icons/ui-icons";
import { NavigationTab } from "@/ui/aomi/navigation-tab";
import { AomiSheet } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { SheetHeader } from "@/wallet/picker/sheet-parts";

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
      data-wallet-focus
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

export function PortfolioTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  counts,
}: {
  label: string;
  items: readonly T[];
  value: T;
  onChange: (item: T) => void;
  counts?: Record<T, number>;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("flex items-center gap-5", counts && "max-sm:gap-3")}
    >
      {items.map((item) => (
        <NavigationTab
          key={item}
          active={value === item}
          onClick={() => onChange(item)}
          className={cn(
            "text-aomi-muted relative gap-1.5 bg-transparent! px-0 py-3",
            "after:bg-aomi-accent-strong after:duration-fast after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:scale-x-0 after:transition-transform aria-pressed:after:scale-x-100 motion-reduce:after:transition-none",
            value === item && "text-aomi-accent-strong",
          )}
        >
          {item}
          {counts && (
            <span className="text-aomi-muted type-meta tabular-nums">
              {" "}
              {counts[item]}
            </span>
          )}
        </NavigationTab>
      ))}
    </div>
  );
}

export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="type-meta flex min-h-8 items-center justify-between gap-3 py-1">
      <span className="text-aomi-muted shrink-0">{label}</span>
      <div className="flex min-w-0 items-center justify-end gap-1.5 text-right [overflow-wrap:anywhere]">
        {children}
      </div>
    </div>
  );
}

// Keep the dialog, header and actions still while the two pages trade places.
function SheetPage({
  wallet,
  kind,
  children,
}: {
  wallet: boolean;
  kind: "token" | "position";
  children: ReactNode;
}) {
  const present = useIsPresent();
  const reduceMotion = useReducedMotion();
  const offset = wallet ? 24 : -24;
  const page = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (present)
      page.current
        ?.querySelector<HTMLButtonElement>("[data-wallet-focus]")
        ?.focus();
  }, [present]);
  return (
    <m.div
      ref={page}
      inert={!present}
      aria-hidden={!present}
      data-testid={present ? `portfolio-${kind}-sheet` : undefined}
      className="col-start-1 row-start-1 min-h-0 min-w-0 overflow-y-auto px-5 pt-2.5 pb-5 max-sm:px-4"
      initial={reduceMotion ? false : { x: offset, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={
        reduceMotion
          ? undefined
          : { x: offset, opacity: 0, transition: { duration: 0.12 } }
      }
      transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
    >
      {children}
    </m.div>
  );
}

export function DetailBody({
  label,
  value,
  side,
  sideLabel,
  summary,
  children,
}: {
  label: string;
  value: string;
  side?: ReactNode;
  sideLabel?: string;
  summary?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="text-aomi-muted type-meta flex justify-between gap-2">
        {label}
        {sideLabel && <span>{sideLabel}</span>}
      </div>
      <div className="mb-4 flex flex-col gap-1">
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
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
}

export function DetailSheet({
  kind,
  className,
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
  className?: string;
  mark: ReactNode;
  title: ReactNode;
  description: ReactNode;
  wallet: boolean;
  children: ReactNode;
  actions?: ReactNode;
  onAsk?: () => void;
  onClose: () => void;
}) {
  const page = (
    <SheetPage key={wallet ? "wallet" : "holdings"} kind={kind} wallet={wallet}>
      {children}
    </SheetPage>
  );
  return (
    <AomiSheet
      fullMobile
      onClose={onClose}
      className={cn("max-w-[422px] sm:h-[560px]", className)}
    >
      <SheetHeader
        onClose={onClose}
        leading={mark}
        title={
          <span className="type-title block leading-tight break-words">
            {title}
          </span>
        }
        description={description}
      />
      <div className="grid min-h-0 flex-1 overflow-clip">
        <LazyMotion features={domAnimation}>
          <AnimatePresence initial={false}>{page}</AnimatePresence>
        </LazyMotion>
      </div>
      {onAsk && (
        <div
          data-testid="portfolio-sheet-actions"
          className="border-aomi-border max-sm:[&>button]:type-meta flex shrink-0 flex-wrap items-center gap-1.5 border-t px-5 py-4 max-[350px]:gap-1 max-[350px]:px-3 max-sm:px-4 [&>button]:h-[35px] max-[350px]:[&>button]:px-2 max-sm:[&>button]:px-2.5"
        >
          <AomiButton
            variant="primary"
            className="mr-auto"
            onClick={() => onAsk()}
          >
            <ChatCircleIcon className="size-4" /> Ask Aomi
          </AomiButton>
          {actions ?? (
            <span className="text-aomi-muted type-meta">Watch only</span>
          )}
        </div>
      )}
    </AomiSheet>
  );
}
