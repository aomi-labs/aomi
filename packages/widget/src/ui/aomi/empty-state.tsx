import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * The one empty state for Chat and Build: an optional muted icon, a short
 * title, one muted line, and an optional action. `compact` fits it inside a
 * table or list frame; the default stands alone on a page or panel.
 */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center px-4 text-center",
        compact ? "py-6" : "min-h-44 py-8",
        className,
      )}
    >
      {icon ? (
        <span
          aria-hidden
          className="text-aomi-muted mb-3 flex items-center justify-center [&_svg:not([class*='size-'])]:size-5"
        >
          {icon}
        </span>
      ) : null}
      <p className={cn("text-aomi-fg", compact ? "type-row" : "type-section")}>
        {title}
      </p>
      {description ? (
        <p className="type-meta text-aomi-muted mt-1 max-w-sm">{description}</p>
      ) : null}
      {action ? <div className="mt-4 flex gap-2">{action}</div> : null}
    </div>
  );
}
