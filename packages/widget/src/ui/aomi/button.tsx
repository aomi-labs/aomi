import { cn } from "@/lib/cn";
import { CircleNotchIcon } from "@/icons/ui-icons";
import type { ComponentProps } from "react";
import { cva, type VariantProps } from "class-variance-authority";

/**
 * The action colours, shared by buttons, links and slotted controls. Primary
 * is warm charcoal with paper ink (pearl in dark) and the only filled dark
 * thing in view; secondary is the tonal grey fill with ink text; on-band is
 * white with black ink on a band; ghost has ink text and a grey hover; then
 * removing: solid wine, or wine text in a thin outline beside a primary.
 * Built only from `aomi-*` tokens.
 */
export const actionAppearance = {
  primary:
    "active:brightness-[.82] dark:active:brightness-90 bg-aomi-action-primary text-aomi-action-ink hover:bg-aomi-action-primary-hover disabled:not-aria-busy:bg-aomi-surface disabled:not-aria-busy:text-aomi-muted",
  secondary:
    "disabled:opacity-50 bg-aomi-action-tonal text-aomi-action-tonal-ink hover:bg-aomi-action-tonal-hover active:bg-aomi-border",
  "on-band":
    "disabled:opacity-50 bg-aomi-on-band text-aomi-on-band-ink hover:bg-[color-mix(in_srgb,var(--aomi-on-band)_88%,var(--aomi-on-band-ink))]",
  ghost:
    "disabled:opacity-50 text-aomi-action-tonal-ink hover:bg-aomi-action-ghost-hover active:bg-aomi-action-tonal-hover",
  /** Removes or refuses, and is the only choice (a row's "Remove", a blocked
   * request's "Reject request"). */
  danger:
    "bg-aomi-action-danger-bg text-aomi-action-danger-fg hover:bg-aomi-action-danger-hover disabled:not-aria-busy:bg-aomi-surface disabled:not-aria-busy:text-aomi-muted",
  /** Refusing beside a primary button: never a second filled button. */
  "danger-outline":
    "border-aomi-action-danger-line text-aomi-action-danger-ink hover:bg-aomi-danger-tint disabled:border-aomi-border disabled:text-aomi-muted",
  /** The committing destructive action, e.g. inside a confirm. */
  "danger-fill":
    "active:brightness-[.82] dark:active:brightness-90 aomi-action-fill [--action-bg:var(--aomi-danger-strong)] text-aomi-on-danger disabled:not-aria-busy:[--action-bg:var(--aomi-surface)] disabled:not-aria-busy:text-aomi-muted",
};

/**
 * Every action button. Use `aomiButton({ variant, size })` directly on links or
 * Radix `asChild` triggers that must render something other than a `<button>`.
 */
export const aomiButton = cva(
  "duration-fast relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap border border-transparent font-medium transition-[color,background-color,border-color,filter] motion-reduce:transition-none disabled:pointer-events-none [&_svg:not([class*='size-'])]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: actionAppearance,
      // Radius and type live per size, not in the base: tailwind-merge cannot
      // see that `rounded-control` and a stock `rounded-*` (or `type-control` and a
      // `text-*` size) conflict, so a base default would never be replaced.
      size: {
        // Heights: 28 inside rows, 32 in toolbars, 40 in forms and popups.
        lg: "rounded-pill type-control h-10 px-5",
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
  VariantProps<typeof aomiButton> & {
    /** Work it started is running: disabled, with a spinner in the label's place. */
    busy?: boolean;
  };

export function AomiButton({
  variant,
  size,
  className,
  type = "button",
  busy = false,
  disabled,
  children,
  ...props
}: AomiButtonProps) {
  return (
    <button
      type={type}
      data-variant={variant ?? "secondary"}
      className={cn(aomiButton({ variant, size }), className)}
      disabled={busy || disabled}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy ? (
        // The spinner stands where the label was, so the button keeps its
        // width. The label still names it.
        <>
          <span className="inline-flex items-center gap-[inherit] opacity-0">
            {children}
          </span>
          <CircleNotchIcon
            aria-hidden
            className="absolute animate-spin motion-reduce:animate-none"
          />
        </>
      ) : (
        children
      )}
    </button>
  );
}
