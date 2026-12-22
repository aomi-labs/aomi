import type { ReactNode } from "react";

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
