import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { CheckIcon } from "@/icons/ui-icons";

/** The drawn tick or dot of a choice, for a row that is itself the control. */
export function CheckMark({
  checked,
  round = false,
  className,
}: {
  checked: boolean;
  /** One of several (a radio), rather than on or off. */
  round?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "duration-fast ease-aomi grid size-4 shrink-0 place-items-center border transition-colors motion-reduce:transition-none",
        round ? "rounded-full" : "rounded-check",
        checked
          ? "border-aomi-accent-strong bg-aomi-accent-strong text-aomi-bg"
          : "border-aomi-muted-soft",
        className,
      )}
    >
      <span
        className={cn(
          "ease-aomi duration-base motion-reduce:transition-none",
          // The tick is drawn from left to right, a dot grows.
          round
            ? cn("transition-[scale,opacity]", !checked && "scale-50 opacity-0")
            : cn(
                "transition-[clip-path]",
                checked
                  ? "[clip-path:inset(0)]"
                  : "[clip-path:inset(0_100%_0_0)]",
              ),
        )}
      >
        {round ? (
          <span className="bg-aomi-bg block size-1.5 rounded-full" />
        ) : (
          <CheckIcon weight="bold" className="size-3" />
        )}
      </span>
    </span>
  );
}

/** The one checkbox or radio: a native input under the drawn mark. */
export function Check({
  type = "checkbox",
  checked,
  children,
  className,
  ...props
}: Omit<ComponentProps<"input">, "type" | "checked"> & {
  type?: "checkbox" | "radio";
  checked: boolean;
  /** The label beside it; without one, pass `aria-label`. */
  children?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "type-control relative flex min-w-0 cursor-pointer items-center gap-2 has-disabled:cursor-default has-disabled:opacity-50",
        className,
      )}
    >
      <input
        type={type}
        checked={checked}
        className="peer sr-only"
        {...props}
      />
      <CheckMark
        checked={checked}
        round={type === "radio"}
        className="peer-focus-visible:ring-aomi-ring peer-focus-visible:ring-2"
      />
      {children}
    </label>
  );
}
