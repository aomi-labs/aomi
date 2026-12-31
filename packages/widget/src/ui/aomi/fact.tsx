import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/** One quiet label and value line in a sheet. */
export function Fact({
  label,
  children,
}: {
  label: ReactNode;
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

/** `Fact` lines as one ruled table, `dense` in a small popup. */
export function Facts({
  dense = false,
  children,
}: {
  dense?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "divide-aomi-border-soft divide-y empty:hidden",
        dense ? "*:min-h-9" : "*:type-row *:min-h-10 *:font-normal",
      )}
    >
      {children}
    </div>
  );
}
