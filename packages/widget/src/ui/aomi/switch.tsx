import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";

/** A small on/off control for settings rows. */
export function Switch({
  checked,
  onCheckedChange,
  className,
  ...props
}: Omit<ComponentProps<"button">, "onChange"> & {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "group/switch focus-visible:ring-aomi-ring duration-fast relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
        checked ? "bg-aomi-accent-strong" : "bg-aomi-border",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          // The knob stretches under the finger and as it crosses.
          "bg-aomi-bg shadow-lift ease-aomi duration-base absolute inset-y-0.5 rounded-full transition-[left,right] motion-reduce:transition-none",
          checked
            ? "right-0.5 left-3.5 group-active/switch:left-[11px]"
            : "right-3.5 left-0.5 group-active/switch:right-[11px]",
        )}
      />
    </button>
  );
}
