import { normalizeWalletAddress } from "@/wallet/wallet-utils";
import type {
  ScheduledRun,
  ScheduledThreadView,
  Workflow,
  WorkflowEntry,
  WorkflowRun,
} from "@aomi-labs/client";
import { STATES, type StateLabel } from "@/ui/aomi/states";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { runLabel } from "./inputs";

const MAIN = "main";

/** The run a schedule, receipt or shortcut names. */
export const runOf = (workflow?: Workflow, name?: string | null) =>
  workflow?.runs.find((run) => run.name === (name ?? MAIN));

/** What a workflow starts with, and what stands for it in lists. */
export const mainRun = (workflow: Workflow) =>
  runOf(workflow) ?? workflow.runs[0]!;

export const runKind = ({ file }: Pick<WorkflowEntry, "file">) =>
  file.endsWith(".ts") ? "script" : "instructions";

export const runText = (workflow: Workflow, run: WorkflowEntry) =>
  workflow.files.find(({ path }) => path === run.file)!.text;

/** A script's packages are the ones its save pinned. */
export const runPackages = ({ packages, digests = {} }: WorkflowEntry) =>
  packages.length ? packages : Object.keys(digests);

/** A run's name, where its workflow has another one. */
export const runName = (name?: string | null, workflow?: Workflow) =>
  name && (workflow?.runs ?? [{ name: MAIN }]).some((run) => run.name !== name)
    ? runLabel(name)
    : undefined;

export const runTitle = (
  title: string,
  name?: string | null,
  workflow?: Workflow,
) => [title, runName(name, workflow)].filter(Boolean).join(" · ");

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
  needs_signature: STATES.toSign,
  awaiting_approval: STATES.toSign,
  confirming: STATES.confirming,
  confirmed: STATES.confirmed,
  partial: { label: "Partly done", tone: "danger" },
  expired: STATES.expired,
  rejected: STATES.rejected,
  review: STATES.toSign,
  superseded: { label: "Unavailable" },
  complete: STATES.done,
  processing: STATES.working,
  pending: STATES.working,
  failed: STATES.failed,
  interrupted: STATES.failed,
};

export function runState(r: ScheduledRun) {
  return states[r.status];
}

export function duration(run: ScheduledRun) {
  return running(run) ||
    requiresDecision(run) ||
    run.status === "review" ||
    run.status === "superseded"
    ? "–"
    : formatDuration(
        Math.max(1, run.last_active_at - (run.preparing_at ?? run.started_at)),
      );
}

export const sources = {
  manual: "Run now",
  chat: "In chat",
  schedule: "Schedule",
};

/** What a run does with the wallet. */
export const purpose = (run: WorkflowEntry) =>
  run.can_trade ? "Prepares transactions" : "Report, read only";

/** How a run or schedule's permission reads everywhere in Workflows. */
export const permissionLabel = (mode: string) =>
  mode === "read" ? "Read only" : mode === "automatic" ? "Instant" : "Ask";

/** What an ask-first schedule leaves for the person. */
export const askFirst = (run: WorkflowEntry) =>
  runKind(run) === "script"
    ? "A simulated transaction will wait for your signature."
    : "You start each run, then review the transaction.";

/** The unambiguous form, for tooltips and for text that leaves the page. */
export const fullTime = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
    hourCycle: "h23",
  });

/** The day a run belongs to in the log: "Today", "Yesterday" or "Dec 20". */
export const dayLabel = (seconds: number) => dayOf(new Date(seconds * 1000));

/** "in 40 s", "12 min ago", "Tomorrow, 08:00" or "Dec 26, 08:00". */
export function shortTime(seconds: number, now = Date.now() / 1000) {
  const delta = Math.round(seconds - now);
  const size = Math.abs(delta);
  if (size < 3600) {
    if (!delta) return "now";
    const span = size < 60 ? size + " s" : Math.floor(size / 60) + " min";
    return delta > 0 ? "in " + span : span + " ago";
  }
  const date = new Date(seconds * 1000);
  return dayOf(date, new Date(now * 1000)) + ", " + formatTime(seconds);
}

function dayOf(date: Date, today = new Date()) {
  const days = Math.round(
    (new Date(date).setHours(0, 0, 0, 0) -
      new Date(today).setHours(0, 0, 0, 0)) /
      86_400_000,
  );
  const day = { "-1": "Yesterday", "0": "Today", "1": "Tomorrow" }[days];
  return day ?? formatDate(date.getTime() / 1000);
}

/** "Every day at 08:00", "Every Monday at 08:00", "Every 6 hours". */
export function cadence(
  task: Pick<ScheduledThreadView, "recurrence_seconds" | "trigger_at"> & {
    next_run_at?: number | null;
  },
) {
  const every = task.recurrence_seconds;
  if (!every) return "Once";
  const at = task.next_run_at ?? task.trigger_at;
  if (every === 604_800)
    return `Every ${new Date(at * 1000).toLocaleDateString(undefined, { weekday: "long" })} at ${formatTime(at)}`;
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
      (unit === "day" ? " at " + formatTime(at) : "")
    );
  }
}
