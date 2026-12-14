import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/cn";

/** The tab's look, for a link that must render as `<a>` (set
 * `aria-current` / `data-active` on the current one). */
export const navigationTabClass =
  "aomi-nav-row text-aomi-control-ink focus-visible:ring-aomi-ring rounded-control type-control inline-flex shrink-0 items-center gap-[7px] whitespace-nowrap px-[11px] py-[7px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset";

/**
 * A standalone section or filter choice. It is a shared nav row: grey on
 * hover, darker grey when selected, the same as the sidebar and modal nav.
 */
export function NavigationTab({
  active,
  className,
  ...props
}: ComponentPropsWithRef<"button"> & { active: boolean }) {
  return (
    <button
      {...props}
      type="button"
      aria-pressed={active}
      className={cn(
        navigationTabClass,
        active && "font-medium",
        className,
      )}
    />
  );
}
