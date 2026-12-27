import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { InfoIcon, WarningCircleIcon } from "@/icons/ui-icons";

const TONE = {
  danger: "bg-aomi-danger-tint text-aomi-danger",
  warning: "bg-aomi-warning-tint text-aomi-warning-ink",
  neutral: "bg-aomi-surface-2 text-aomi-muted",
};

/**
 * The one message box: what went wrong (red, the default), what to watch for
 * (amber) or a plain note (grey), with an optional way out.
 */
export function Notice({
  tone = "danger",
  onRetry,
  action,
  className,
  children,
}: {
  tone?: keyof typeof TONE;
  /** Adds a Try again button. */
  onRetry?: () => void;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const Icon = tone === "neutral" ? InfoIcon : WarningCircleIcon;
  return (
    <div
      role={tone === "neutral" ? "status" : "alert"}
      className={cn(
        "rounded-control type-meta flex items-start gap-2 px-3 py-2.5",
        TONE[tone],
        className,
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</div>
      {onRetry ? (
        <AomiButton
          variant="ghost"
          size="sm"
          onClick={onRetry}
          className="-my-1.5 -mr-1.5 text-current"
        >
          Try again
        </AomiButton>
      ) : null}
      {action}
    </div>
  );
}
