import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/** A read-only value at the end of a `DetailRow`: 12/500 in the foreground. */
export const detailValueClass = "text-aomi-fg type-meta font-medium";

/**
 * One settings row: the label 14/400 with an optional muted line under it,
 * and the control, value or action at the row end. Chat's Settings and
 * Build's detail cards both use it, so their rows share one height and one
 * alignment. Below `sm` the end block wraps under the label.
 *
 * `wrap` lets a long value (a list of origins, a sentence) take up to half of
 * the row and wrap there instead of keeping its natural width.
 */
export function DetailRow({
  label,
  hint,
  hintMono = false,
  wrap = false,
  className,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  hintMono?: boolean;
  wrap?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-start gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5",
        className,
      )}
    >
      <div className="min-w-0 flex-1">
        <span className="type-row font-normal leading-none">{label}</span>
        {hint && (
          <span
            className={`text-aomi-muted mt-1 block type-meta leading-snug [overflow-wrap:anywhere] ${
              hintMono ? "font-mono" : ""
            }`}
          >
            {hint}
          </span>
        )}
      </div>
      <div
        className={
          wrap
            ? "min-w-0 [overflow-wrap:anywhere] sm:max-w-1/2 sm:text-right"
            : "shrink-0"
        }
      >
        {children}
      </div>
    </div>
  );
}
