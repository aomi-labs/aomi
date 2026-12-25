"use client";

import type { ComponentProps } from "react";
import { ArrowUpIcon, CircleNotchIcon, SquareIcon } from "@/icons/ui-icons";
import { testIds } from "@/test-ids";
import { AomiButton } from "@/ui/aomi/button";
import { cn } from "@/lib/cn";

const swap =
  "ease-aomi duration-slow absolute inset-0 m-auto transition-[translate,scale,opacity]";

/**
 * Send, which becomes Stop while Aomi works. One button throughout, so the
 * arrow leaves with the message and the square settles in its place. Charcoal
 * only when there is something to send.
 */
export function SendButton({
  stop = false,
  stopping = false,
  disabled,
  className,
  ...props
}: Omit<ComponentProps<typeof AomiButton>, "busy" | "children"> & {
  stop?: boolean;
  stopping?: boolean;
}) {
  return (
    <AomiButton
      type={stop ? "button" : "submit"}
      variant="primary"
      size="icon"
      data-testid={stop ? testIds.stop : testIds.send}
      aria-label={
        !stop
          ? "Send message"
          : stopping
            ? "Stopping generation"
            : "Stop generating"
      }
      aria-busy={stopping || undefined}
      disabled={stopping || disabled}
      // Focus stays in the message.
      onMouseDown={(event) => event.preventDefault()}
      className={cn(
        "relative mr-2 md:mr-2.5",
        stop && "bg-aomi-surface-2 text-aomi-fg hover:bg-aomi-fill-hover",
        stopping && "disabled:text-aomi-fg",
        className,
      )}
      {...props}
    >
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden
        className={cn(
          "duration-slow absolute -inset-px size-8 animate-spin transition-opacity",
          (!stop || stopping) && "opacity-0",
        )}
        style={{ animationDuration: "var(--aomi-loop-progress)" }}
      >
        <circle
          cx="16"
          cy="16"
          r="15.2"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeDasharray="26 70"
        />
      </svg>
      <span className="absolute inset-0 overflow-hidden rounded-full">
        <ArrowUpIcon
          className={cn(
            swap,
            "size-4",
            (stop || stopping) && "-translate-y-5 opacity-0",
          )}
        />
      </span>
      <SquareIcon
        weight="fill"
        className={cn(
          swap,
          "size-3",
          stop && !stopping ? "delay-60" : "scale-20 opacity-0",
        )}
      />
      {stopping && (
        <CircleNotchIcon className="size-4 animate-spin motion-reduce:animate-none" />
      )}
    </AomiButton>
  );
}
