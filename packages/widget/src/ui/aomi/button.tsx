import { cn } from "@/lib/cn";
import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";

/**
 * The action colours, shared by buttons, links and slotted controls. Primary
 * is solid blue with white ink; secondary is the tonal pale blue with
 * deep-blue ink; on-band is white with black ink on a blue band; ghost has
 * deep-blue ink and a pale-blue hover; then the quiet destructive
 * (pale pink, red text) and the committing destructive fill.
 * Built only from `aomi-*` tokens.
 */
export const actionAppearance = {
  primary:
    "bg-aomi-action-primary text-aomi-action-ink hover:bg-aomi-action-primary-hover",
  secondary:
    "bg-aomi-action-tonal text-aomi-action-tonal-ink hover:bg-aomi-action-tonal-hover",
  "on-band":
    "bg-aomi-on-band text-aomi-on-band-ink hover:bg-[color-mix(in_srgb,var(--aomi-on-band)_88%,var(--aomi-on-band-ink))]",
  ghost:
    "text-aomi-action-tonal-ink hover:bg-aomi-action-ghost-hover active:bg-aomi-action-ghost-hover",
  /** Quiet destructive entry point (e.g. a row's "Remove", Reject). */
  danger:
    "bg-aomi-action-danger-bg text-aomi-action-danger-fg hover:bg-aomi-action-danger-hover",
  /** The committing destructive action, e.g. inside a confirm. */
  "danger-fill":
    "aomi-action-fill [--action-bg:var(--aomi-danger-strong)] text-aomi-on-danger",
};

/**
 * Aomi action buttons. `ui/button` keeps the shadcn vocabulary for registry
 * consumers; redesigned surfaces use this. Use `aomiButton({ variant, size })`
 * directly on links or Radix `asChild` triggers that must render something
 * other than a `<button>`.
 */
export const aomiButton = cva(
  "duration-fast inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border border-transparent font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: actionAppearance,
      // Radius and type live per size, not in the base: tailwind-merge cannot
      // see that `rounded-control` and a stock `rounded-*` (or `type-control` and a
      // `text-*` size) conflict, so a base default would never be replaced.
      size: {
        md: "rounded-pill type-control h-8 px-3.5",
        sm: "rounded-pill type-control h-7 px-3",
        icon: "rounded-pill size-8",
        "icon-sm": "rounded-pill size-7",
      },
    },
    defaultVariants: { variant: "secondary", size: "md" },
  },
);

export type AomiButtonProps = ComponentProps<"button"> &
  VariantProps<typeof aomiButton>;

export function AomiButton({
  variant,
  size,
  className,
  type = "button",
  ...props
}: AomiButtonProps) {
  return (
    <button
      type={type}
      className={cn(aomiButton({ variant, size }), className)}
      {...props}
    />
  );
}
