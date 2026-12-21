import { normalizeWalletAddress } from "@/wallet/wallet-utils";
import type { StateLabel } from "./ledger";
import type { ScheduledRun } from "@aomi-labs/client";

export function matchesWalletAddress(address: string, value: string) {
  const family = address.startsWith("0x") ? "evm" : "svm";
  return (
    normalizeWalletAddress(family, address) ===
    normalizeWalletAddress(family, value)
  );
}

export function requiresDecision(run: ScheduledRun) {
  return run.status === "needs_signature" || run.status === "awaiting_approval";
}

export function running(run: ScheduledRun) {
  return (
    run.status === "processing" ||
    run.status === "pending" ||
    run.status === "confirming" ||
    requiresDecision(run)
  );
}

const states: Record<ScheduledRun["status"], StateLabel> = {
  needs_signature: { label: "To sign", tone: "warning" },
  awaiting_approval: { label: "Needs approval", tone: "warning" },
  confirming: { label: "Confirming", tone: "accent" },
  confirmed: { label: "Confirmed", tone: "success" },
  partial: { label: "Partly completed", tone: "warning" },
  expired: { label: "Expired", tone: "warning" },
  rejected: { label: "Rejected", tone: "danger" },
  review: { label: "Ready for review", tone: "warning" },
  superseded: { label: "Unavailable" },
  complete: { label: "Completed", tone: "success" },
  processing: { label: "Running", tone: "accent" },
  pending: { label: "Pending", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
  interrupted: { label: "Interrupted", tone: "danger" },
};

export const runFilters = Object.values(states).map((s) => s.label);

export function runState(r: ScheduledRun) {
  return states[r.status];
}

export function duration(run: ScheduledRun) {
  return running(run) || run.status === "review" || run.status === "superseded"
    ? "—"
    : Math.max(0, run.last_active_at - (run.preparing_at ?? run.started_at)) +
        "s";
}

/** How a run or schedule's permission reads everywhere in Workflows. */
export const permissionLabel = (mode: string) =>
  mode === "read"
    ? "Read only"
    : mode === "automatic"
      ? "Automatic"
      : "Review each run";

export function localTime(
  seconds: number,
  precision: "minute" | "second" = "minute",
) {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: precision === "second" ? "2-digit" : undefined,
    timeZoneName: "short",
  });
}

export function cadence(seconds?: number | null) {
  if (!seconds) return "Once";
  for (const [unit, scale] of [
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ] as const) {
    if (seconds % scale === 0)
      return seconds === scale
        ? `Every ${unit}`
        : `Every ${seconds / scale} ${unit}s`;
  }
}
