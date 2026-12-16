import type { ScheduledRun } from "@aomi-labs/client";

export function runOutcome(run: ScheduledRun): "success" | "failure" | null {
  if (run.status === "processing" || run.status === "pending") return null;
  return run.status === "complete" ? "success" : "failure";
}

export function localTime(seconds: number) {
  return new Date(seconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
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
