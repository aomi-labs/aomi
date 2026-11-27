import { cn } from "@/lib/cn";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type StatusTone =
  | "neutral"
  | "accent"
  | "success"
  | "warning"
  | "danger";

const TONE: Record<StatusTone, string> = {
  neutral: "bg-aomi-surface-2 text-aomi-muted",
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
 * A state label ("Active", "Needs renewal", "Failed"): borderless, tinted by
 * tone. For plain labels with no state (a plan, a family, a kind) use `Tag`.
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
        "inline-flex h-5 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-chip px-2 type-label leading-none",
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

/** A plain label with no state (a plan, an address family, a kind): one
 * borderless pill. States use `StatusPill`. */
export function Tag({
  className,
  children,
  ...props
}: Omit<ComponentPropsWithoutRef<"span">, "children"> & {
  children: ReactNode;
}) {
  return (
    <span
      {...props}
      className={cn(
        "bg-aomi-tag text-aomi-tag-ink rounded-chip inline-flex h-[18px] shrink-0 items-center whitespace-nowrap px-[7px] font-sans type-label uppercase leading-none tracking-wide",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Sits where a row's "Active" pill or check goes while that row is on its way
 * there: a thin muted ring, like the buttons' loading state.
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
      className={cn(
        "border-aomi-border border-t-aomi-muted inline-block size-3.5 shrink-0 animate-spin rounded-full border-[1.5px] [animation-duration:var(--aomi-loop-spin)]",
        className,
      )}
    />
  );
}
