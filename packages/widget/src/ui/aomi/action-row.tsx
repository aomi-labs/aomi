"use client";

import { cn } from "@/lib/cn";
import type { ReactNode } from "react";
import { CaretRightIcon, type IconComponent } from "@/icons/ui-icons";

/** The end of a row that opens somewhere else. In place, use `FoldCaret`. */
export const RowCaret = ({ className }: { className?: string }) => (
  <CaretRightIcon
    aria-hidden
    className={cn("text-aomi-muted size-3.5 shrink-0", className)}
  />
);

/**
 * One action in a Manage sheet: icon, label, an optional line, and a › when
 * it opens a step (or `trailing`, e.g. a switch). `danger` draws it red; put
 * it alone in the last `ListGroup`.
 */
export function ActionRow({
  icon: Icon,
  label,
  description,
  value,
  trailing,
  step = false,
  danger = false,
  disabled,
  onClick,
}: {
  icon: IconComponent;
  label: string;
  description?: ReactNode;
  /** A quiet count or state before the ›. */
  value?: ReactNode;
  trailing?: ReactNode;
  /** Opens another step or dialog: shows a ›. */
  step?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "hover:bg-aomi-hover focus-visible:ring-aomi-ring flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset disabled:opacity-50",
        danger ? "text-aomi-danger" : "text-aomi-fg",
      )}
    >
      {/* A 32px box, so labels line up with rows that lead with a mark. */}
      <span className="flex size-8 shrink-0 items-center justify-center">
        <Icon
          className={cn("size-4", danger ? "text-aomi-danger" : "text-aomi-fg")}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-row font-normal">{label}</span>
        {description ? (
          <span
            className={cn(
              "type-meta truncate",
              danger ? "text-aomi-danger" : "text-aomi-muted",
            )}
          >
            {description}
          </span>
        ) : null}
      </span>
      {value !== undefined ? (
        <span className="type-row text-aomi-muted shrink-0 font-normal tabular-nums">
          {value}
        </span>
      ) : null}
      {trailing ?? (step ? <RowCaret /> : null)}
    </button>
  );
}
