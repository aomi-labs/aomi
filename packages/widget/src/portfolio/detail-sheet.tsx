"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CaretLeftIcon, ChatCircleIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { SheetPage, SheetStack } from "@/ui/aomi/sheet-stack";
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
  kind: "token" | "position" | "account";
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
  return (
    <SheetStack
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
      <div className="flex min-h-0 flex-1 flex-col overflow-clip">
        <SheetPage depth={wallet ? 1 : 0}>
          <div
            key={String(wallet)}
            data-testid={`portfolio-${kind}-sheet`}
            className="min-h-0 overflow-y-auto px-5 pt-2.5 pb-5 max-sm:px-4"
          >
            {children}
          </div>
        </SheetPage>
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
          {actions}
        </div>
      )}
    </SheetStack>
  );
}
