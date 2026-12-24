import { cn } from "@/lib/cn";
import { Motif } from "./motif";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type StatusTone =
  | "neutral"
  | "accent"
  | "success"
  | "warning"
  | "danger";

const TONE: Record<StatusTone, string> = {
  neutral: "bg-aomi-surface-2 text-aomi-muted-strong",
  accent: "bg-aomi-accent-subtle text-aomi-accent-strong",
  success: "bg-aomi-success-tint text-aomi-success",
  // Amber text uses the warning ink: raw amber on its own tint is under AA.
  warning: "bg-aomi-warning-tint text-aomi-warning-ink",
  danger: "bg-aomi-danger-tint text-aomi-danger",
};

/**
 * The tone of a transaction, run or delivery state: done is success, in
 * flight is warning, failed or refused is danger, anything else neutral.
 * One map for Chat's activity and Build's Operate tables.
 */
export function statusTone(status: unknown): StatusTone {
  switch (String(status ?? "").toLowerCase()) {
    case "confirmed":
    case "success":
    case "succeeded":
    case "ok":
    case "active":
    case "live":
    case "healthy":
    case "delivered":
    case "paid":
    case "settled":
      return "success";
    case "submitted":
    case "pending":
    case "running":
    case "queued":
    case "warn":
    case "warning":
    case "degraded":
    case "retrying":
      return "warning";
    case "failed":
    case "failure":
    case "error":
    case "rejected":
    case "reverted":
    case "expired":
    case "down":
      return "danger";
    default:
      return "neutral";
  }
}

/**
 * A small label: a state ("Active", "Failed") tinted by tone, or a kind (a
 * plan, an address family) in the neutral grey. A picked value uses `Chip`.
 * Not for the chat's working trace — tool and trace chips have their own
 * component and must stay visually distinct.
 */
export function StatusPill({
  tone = "neutral",
  dot = false,
  className,
  children,
  ...props
}: Omit<ComponentPropsWithoutRef<"span">, "children"> & {
  tone?: StatusTone;
  /** Leading 6px dot in the tone's color. */
  dot?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      {...props}
      data-status-tone={tone}
      className={cn(
        "rounded-chip type-label inline-flex h-5 shrink-0 items-center gap-1.5 px-2 leading-none whitespace-nowrap",
        TONE[tone],
        className,
      )}
    >
      {dot ? (
        <span aria-hidden className="size-1.5 rounded-full bg-current" />
      ) : null}
      {children}
    </span>
  );
}

/** A value someone picked or a named thing (a limit, an agent): 24px, in ink.
 * `round` is a network's label. States and kinds use `StatusPill`. */
export function Chip({
  icon,
  round = false,
  className,
  children,
  ...props
}: Omit<ComponentPropsWithoutRef<"span">, "children"> & {
  icon?: ReactNode;
  round?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      {...props}
      className={cn(
        "bg-aomi-surface-2 text-aomi-fg inline-flex max-w-full items-center gap-1.5 whitespace-nowrap [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
        round
          ? "type-meta h-6.5 rounded-full px-2.5"
          : "rounded-chip type-control h-6 px-2 font-medium",
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

/**
 * Sits where a row's "Active" pill or check goes while that row is on its way
 * there: a pearl held until it is set.
 */
export function PendingMark({
  label = "Activating",
  className,
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span
      role="status"
      aria-label={label}
      className={cn("text-aomi-muted inline-flex shrink-0", className)}
    >
      <Motif name="pearl" state="held" className="size-3.5" />
    </span>
  );
}
