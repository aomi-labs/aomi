import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { listGroupClass } from "@/ui/aomi/list-group";

/** The frame every tool card shares: a title block, the body, then an
 * optional grey footer band for the card's actions or totals. */
export function ToolCard({
  title,
  description,
  aside,
  footer,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div {...props} className={cn(listGroupClass, "type-meta my-2", className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <p className="type-section text-aomi-fg">{title}</p>
          {description && <p className="text-aomi-muted mt-1">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
      {footer && (
        <div className="border-aomi-border bg-aomi-surface flex min-h-14 flex-wrap items-center justify-end gap-2 border-t py-3 pl-5 pr-3.5">
          {footer}
        </div>
      )}
    </div>
  );
}

/** A Library row: borderless, grey on hover and when checked. */
export const pickRow =
  "rounded-control hover:bg-aomi-surface has-[:checked]:bg-aomi-surface flex min-h-14 w-full cursor-pointer items-center gap-3 px-3.5 py-3 text-left transition-colors";
