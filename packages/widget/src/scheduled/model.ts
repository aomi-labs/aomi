import { normalizeWalletAddress } from "@/wallet/wallet-utils";
import type { StateLabel } from "./ledger";
import type {
  ScheduledRun,
  ScheduledThreadView,
  Workflow,
  WorkflowRun,
} from "@aomi-labs/client";
import { formatDuration } from "@/thread/working-trace";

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

/** The run stops here until the person acts. */
export const needsYou = (run: WorkflowRun) =>
  !run.test && (requiresDecision(run) || run.status === "review");

/** Work is moving on its own. A run that waits for the person is not. */
export function running(run: ScheduledRun) {
  return (
    run.status === "processing" ||
    run.status === "pending" ||
    run.status === "confirming"
  );
}

/** The host stopped the schedule because a package it was saved with changed. */
export const packageChanged = (task: ScheduledThreadView) =>
  /package.* (?:changed|updated)/i.test(task.last_error ?? "");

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

export function runState(r: ScheduledRun) {
  return states[r.status];
}

export function duration(run: ScheduledRun) {
  return running(run) ||
    requiresDecision(run) ||
    run.status === "review" ||
    run.status === "superseded"
    ? "—"
    : formatDuration(run.last_active_at - (run.preparing_at ?? run.started_at));
}

export const sources = {
  manual: "Run now",
  chat: "In chat",
  schedule: "Schedule",
};

/** How a run or schedule's permission reads everywhere in Workflows. */
export const permissionLabel = (mode: string) =>
  mode === "read"
    ? "Read only"
    : mode === "automatic"
      ? "Automatic"
      : "Review each run";

/** What an ask-first schedule leaves for the person. */
export const askFirst = ({ kind }: Pick<Workflow, "kind">) =>
  kind === "script"
    ? "A simulated transaction will wait for your signature."
    : "You start each run, then review the transaction.";

/** The unambiguous form, for tooltips and for text that leaves the page. */
export const fullTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
  });

/** The day a run belongs to in the log: "Today", "Yesterday" or "Dec 20". */
export const dayLabel = (seconds: number) => dayOf(new Date(seconds * 1000));

const clock = (date: Date) =>
  date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "in 40 s", "12 min ago", "Tomorrow, 8:00 AM" or "Dec 26, 8:00 AM". */
export function shortTime(seconds: number, now = Date.now() / 1000) {
  const delta = Math.round(seconds - now);
  const size = Math.abs(delta);
  if (size < 3600) {
    if (!delta) return "now";
    const span = size < 60 ? size + " s" : Math.floor(size / 60) + " min";
    return delta > 0 ? "in " + span : span + " ago";
  }
  const date = new Date(seconds * 1000);
  return dayOf(date, new Date(now * 1000)) + ", " + clock(date);
}

function dayOf(date: Date, today = new Date()) {
  const days = Math.round(
    (new Date(date).setHours(0, 0, 0, 0) -
      new Date(today).setHours(0, 0, 0, 0)) /
      86_400_000,
  );
  const day = { "-1": "Yesterday", "0": "Today", "1": "Tomorrow" }[days];
  return (
    day ??
    date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
    })
  );
}

/** "Every day at 8:00 AM", "Every Monday at 8:00 AM", "Every 6 hours". */
export function cadence(
  task: Pick<ScheduledThreadView, "recurrence_seconds" | "trigger_at"> & {
    next_run_at?: number | null;
  },
) {
  const every = task.recurrence_seconds;
  if (!every) return "Once";
  const at = new Date((task.next_run_at ?? task.trigger_at) * 1000);
  if (every === 604_800)
    return `Every ${at.toLocaleDateString(undefined, { weekday: "long" })} at ${clock(at)}`;
  for (const [unit, scale] of [
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ] as const) {
    if (every % scale) continue;
    const count = every / scale;
    return (
      (count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`) +
      (unit === "day" ? " at " + clock(at) : "")
    );
  }
}
