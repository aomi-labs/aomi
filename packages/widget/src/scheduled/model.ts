import { normalizeWalletAddress } from "@/wallet/wallet-utils";
import {
  runActive,
  runNeedsDecision,
  type ScheduledRun,
  type ScheduledThreadView,
  type Workflow,
  type WorkflowEntry,
  type WorkflowRun,
} from "@aomi-labs/client";
import { STATES, type StateLabel } from "@/ui/aomi/states";
import { formatDate, formatDuration, formatTime, plural } from "@/lib/format";
import { runLabel } from "./inputs";

const MAIN = "main";

/** A run as a schedule's history lists it, or in full. */
export type AnyRun = Pick<
  ScheduledRun,
  keyof ScheduledRun & keyof WorkflowRun
> &
  Partial<ScheduledRun> &
  Partial<Omit<WorkflowRun, keyof ScheduledRun>>;

/** How many past runs a popup lists before its "All" link. */
export const SHOWN = 3;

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

export const awaitsDecision = ({ state }: { state: string }) =>
  state === "needs_signature" || state === "awaiting_approval";

/** The run stops here until the person acts. */
export const needsYou = (run: AnyRun) =>
  !run.test && (runNeedsDecision(run) || run.status === "review");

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

export function runState({
  status,
  request,
}: Pick<ScheduledRun, "status" | "request">) {
  if (request?.check_wallet && status !== "partial" && status !== "confirmed")
    return STATES.unknown;
  return states[status];
}

/** A report is Markdown; a row or a system notification shows plain text. */
export const plain = (text?: string | null) =>
  (text ?? "")
    .replace(/(```|~~~)[\s\S]*?(\1|$)/g, " ")
    .replace(/\{\{[^}]*\}\}/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#+|>|[-*])\s+/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** A fragment as a sentence of its own. */
export const sentence = (text: string) =>
  text && text.replace(/[.\s]*$/, "").replace(/([!?…])?$/, (end) => end || ".");

/** How often a request was renewed before this one. */
export function updates(run: AnyRun) {
  const count = run.request?.updates;
  if (count) return count === 1 ? "updated once" : `updated ${count} times`;
}

/** What a run found or how it ended, in one line. Nothing when its state
 * already says all there is. */
export function runResult(run: AnyRun): string | undefined {
  const states = run.transactions?.map((tx) => tx.state);
  const count = states?.length ?? run.transaction_count ?? 0;
  const confirmed =
    states?.filter((state) => state === "confirmed").length ??
    run.confirmed_count ??
    0;
  const summary = plain(run.summary) || undefined;
  switch (run.status) {
    case "processing":
    case "pending":
      return run.steps?.findLast((step) => step.status === "running")?.label;
    // One transaction can confirm in a run that then failed.
    case "partial":
      return count
        ? `${confirmed} of ${plural(count, "transaction")} confirmed`
        : undefined;
    case "confirming":
      return count > 1
        ? `${confirmed} of ${count} transactions confirmed`
        : undefined;
    // The summary was written before anything was signed.
    case "confirmed":
      if (run.request?.after?.matched) return "Confirmed, but it’s still true";
      if (run.request?.after?.observed) {
        const { observed } = run.request.after;
        return reading(observed) ? "Now " + observed.trim() : observed;
      }
      return count > 1
        ? plural(count, "transaction") + " confirmed"
        : "Transaction confirmed";
    case "failed":
      return count > 1
        ? plural(count, "transaction") + " failed"
        : count
          ? "Transaction failed"
          : summary;
    case "expired":
      if (run.request?.check_wallet) return "Not confirmed in time";
      if (run.request?.after?.matched === false) return "No longer needed";
      // A schedule's own rows do not say which of the two it was.
      return run.can_prepare_again === undefined
        ? undefined
        : run.can_prepare_again
          ? "Not signed in time"
          : "Not confirmed in time";
    case "interrupted":
      return run.preparing_at && run.permission !== "read" && !count
        ? "Stopped before wallet review"
        : "Stopped before it finished";
    case "superseded":
      return "Replaced, paused or cancelled";
    case "rejected":
      return undefined;
    default:
      return summary;
  }
}

/** When a schedule starts this failed run's workflow again, if it will. */
export function retryOf(run: WorkflowRun, tasks?: ScheduledThreadView[]) {
  if (run.source !== "schedule") return;
  if (run.status !== "failed" && run.status !== "interrupted") return;
  return tasks?.find(
    (task) =>
      task.id === run.job_id &&
      !task.paused &&
      !task.retired &&
      task.next_run_at != null &&
      !!(task.recurrence_seconds || task.condition_recurring),
  );
}

/** What a check read, when it is one short number with its unit: "1,740
 * USDC", "11 gwei", "4.2%", "$1,300". Other text is a sentence. */
export const reading = (observed?: string | null) =>
  /^(?!0x)[-−+]?[$€£]?\d[\d,]*(?:\.\d+)?(?:\s?(?:%|\p{L}[\p{L}\d./]{0,11}))?$/iu.exec(
    observed?.trim() ?? "",
  )?.[0];

export function duration(
  run: Pick<ScheduledRun, "status" | "started_at" | "last_active_at"> &
    Partial<Pick<WorkflowRun, "preparing_at">>,
) {
  return runActive(run) ||
    runNeedsDecision(run) ||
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
  run.can_trade ? "Prepares transactions" : "Read only";

/** How a run or schedule's permission reads everywhere in Workflows. */
export const permissionLabel = (mode: string) =>
  mode === "read"
    ? "Read only"
    : mode === "automatic"
      ? "Instant"
      : "Asks you first";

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

/** "14:02", or "Yesterday, 14:02" on another day. It never counts. */
export function clockTime(seconds: number) {
  const day = dayLabel(seconds);
  return (day === "Today" ? "" : day + ", ") + formatTime(seconds);
}

/** Why a condition's last reading is old, once checks fail. */
export const unreadableFor = (task: ScheduledThreadView) =>
  `Couldn’t read this since ${clockTime(task.unreadable_since!)}.` +
  (task.paused || task.retired ? "" : " Aomi is still trying.");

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
