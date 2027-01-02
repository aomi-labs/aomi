import type { DisplayChip } from "../agent/types";
import { stepOutcome } from "./display";
import { isFailedStep, isFinished, type TraceItem } from "./items";
import { parseRecord } from "./portfolio";
import {
  chipKey,
  isFound,
  isPackageChip,
  statusLabel,
  subjectOf,
  type StepView,
} from "./rows";
import type { Display, TraceRun, TraceToolPart } from "./types";

/**
 * Trying again is part of the work, so a trace says what the work came to.
 * A signature or a sent transaction that went wrong always shows, and so does
 * anything that was to be prepared, saved, sent or run and never was. Only a
 * read can be done without.
 */

/** Built-in reads. A tier alone doesn't tell: saving a schedule and running a
 * workflow carry a read's. */
const READS = new Set([
  "portfolio_read",
  "search_tokens",
  "price_history",
  "evm.read",
  "evm.account",
  "evm_call",
  "evm_get_contract",
  "evm_get_account_info",
  "evm_get_context",
  "svm_get_context",
  "svm_get_account_info",
  "svm_get_program",
  "svm_derive_address",
  "get_transaction",
  "list_transactions",
  "get_user_state",
  "read_tool_output",
  "search_docs",
  "web_search",
  "web_fetch",
  "list_skills",
  "tool_search",
  "rules_get",
  "list_schedules",
  "search_workflows",
  "get_workflow",
  "search_runs",
  "get_run",
]);
/** A failed status is what these found, not how the call went. */
const LOOKUPS = new Set(["get_transaction", "get_run"]);
const READ_TIER = 2;
const DRAFTS = new Set(["glyph:prepare", "glyph:stage"]);
/** What only the same tool can make good. */
const WRITES = new Set([
  "glyph:clock",
  "glyph:workflow",
  "glyph:send",
  "glyph:wallet",
]);

type Failure = Pick<StepView, "tool" | "icon" | "chips" | "display">;

/** Later work can stand in for it. A package's preparation from a host that
 * filed it under reads still says what it is. */
export const isRead = ({ tool, icon, chips, display }: Failure): boolean =>
  !!display &&
  display.tier >= READ_TIER &&
  !["glyph:sign", "glyph:send"].includes(icon) &&
  (READS.has(tool ?? "") ||
    (display.tier === READ_TIER &&
      chips.some(isPackageChip) &&
      !DRAFTS.has(icon) &&
      !display.title.done.startsWith("Prepared ")));

const isAnswer = ({ tool, display }: Failure): boolean =>
  LOOKUPS.has(tool ?? "") && display?.result?.kind !== "problem";

/** A signature, or a transaction that was sent and undone. */
const isFinal = ({ icon, chips }: Failure): boolean =>
  icon === "glyph:sign" ||
  icon === "glyph:send" ||
  chips.some((chip) => chip.kind === "status" && chip.label === "Reverted");

/** It failed and nothing made up for it. */
const isLoud = (view: StepView): boolean =>
  view.outcome === "failed" && !view.quiet && !isRead(view);

const argsOf = (tool: TraceToolPart) => {
  const args = parseRecord(tool.argsText ?? tool.args);
  if (!args || !Object.keys(args).length) return undefined;
  // A read's topic is only the words over it.
  return JSON.stringify(
    READS.has(tool.toolName) ? { ...args, topic: undefined } : args,
  );
};

/** Where two calls ran, for whom and on which workflow, as far as both say. */
const agree = (a?: Display, b?: Display): boolean =>
  [
    (chip: DisplayChip) => chip.kind === "chain",
    (chip: DisplayChip) => chip.kind === "wallet",
    (chip: DisplayChip) =>
      chip.kind === "text" && chip.icon === "glyph:workflow",
    isPackageChip,
  ].every((about) => {
    const [ours, theirs] = [a, b].map((display) =>
      (display?.chips ?? []).filter(about).map(chipKey),
    );
    return (
      !ours!.length ||
      !theirs!.length ||
      ours!.some((key) => theirs!.includes(key))
    );
  });

/** The same words about the same chain, target and amounts. */
function saysSame(a?: Display, b?: Display): boolean {
  if (!a || !b || a.title.done !== b.title.done) return false;
  const said = a.chips.filter((chip) => chip.kind !== "status");
  const again = new Set(b.chips.map(chipKey));
  return (
    said.length > 0 &&
    subjectOf(a) === subjectOf(b) &&
    said.every((chip) => !isFound(chip) || again.has(chipKey(chip)))
  );
}

/** The same call again. */
function isRetry(failed: TraceToolPart, later: TraceToolPart): boolean {
  if (failed.toolName !== later.toolName) return false;
  const args = argsOf(failed);
  return (
    (!!args &&
      args === argsOf(later) &&
      agree(failed.display, later.display)) ||
    saysSame(failed.display, later.display)
  );
}

/** Later work that did what the failed step was for. */
function madeGood(view: StepView, later: StepView): boolean {
  if (!later.done || later.outcome === "failed" || isRead(later)) return false;
  if (isFinal(view))
    return (
      later.outcome === "success" &&
      later.icon === view.icon &&
      saysSame(view.display, later.display)
    );
  const again = !!view.tool && later.tool === view.tool;
  // Saving another one doesn't save this one.
  if (WRITES.has(view.icon)) return again && agree(view.display, later.display);
  if (again) return true;
  return (
    later.icon === "glyph:sign" ||
    (view.icon === "glyph:simulate"
      ? later.icon === view.icon
      : DRAFTS.has(later.icon))
  );
}

/** It came to something a person would call progress. */
export const hasWorked = (item: TraceItem): boolean =>
  item.kind === "tool" &&
  isFinished(item.tool) &&
  !item.tool.display?.quiet &&
  stepOutcome(item.tool.display, item.tool.result) === "success";

/** Two of these are two events, however alike. */
const isOnce = ({ toolName, display }: TraceToolPart): boolean => {
  if (!display) return false;
  const view = { ...display, tool: toolName, display };
  return isFinal(view) || isAnswer(view);
};

/** A try that failed and its retry are one step, where the retry is. */
export function foldRetries<T extends TraceToolPart, R extends TraceRun>(
  items: readonly TraceItem<T, R>[],
): TraceItem<T, R>[] {
  const kept = [...items];
  for (let i = 0; i < kept.length; i++) {
    const item = kept[i]!;
    if (
      item.kind !== "tool" ||
      !isFinished(item.tool) ||
      !isFailedStep(item.tool.display, item.tool.result) ||
      isOnce(item.tool)
    )
      continue;
    const at = kept.findIndex(
      (later, index) =>
        index > i && later.kind === "tool" && isRetry(item.tool, later.tool),
    );
    const retry = kept[at];
    if (retry?.kind !== "tool") continue;
    kept[at] = {
      ...retry,
      tries: (item.tries ?? 1) + 1,
      // Straight after it, the row carries on instead of a new one arriving.
      ...(at === i + 1 && { key: item.key }),
    };
    kept.splice(i--, 1);
  }
  return kept;
}

const unmarked = (chips: readonly DisplayChip[]) =>
  chips.filter((chip) => chip.kind !== "status");

/**
 * How failures read in one burst. The step the turn is on may still be tried
 * again, so it keeps working. A read the work went on without says so quietly.
 * Anything else that failed says it did, and stays the news until later work
 * made it good or, while the turn works, still may.
 */
export function settleFailures<S extends { view: StepView }>(
  steps: readonly S[],
  {
    running = false,
    newest = running,
    recovered = false,
    later = [],
  }: {
    /** The turn still works. */
    running?: boolean;
    /** The turn is on this burst's last step. */
    newest?: boolean;
    /** Something after this burst succeeded. */
    recovered?: boolean;
    /** The steps after this burst. */
    later?: readonly StepView[];
  } = {},
): S[] {
  const progress = steps.findLastIndex(
    ({ view }) => view.done && !view.quiet && view.outcome === "success",
  );
  return steps.map((step, index) => {
    const { view } = step;
    const { display } = view;
    if (!view.done || view.outcome !== "failed" || !display || isAnswer(view))
      return step;
    const made = () =>
      [...steps.slice(index + 1).map(({ view }) => view), ...later].some(
        (other) => madeGood(view, other),
      );
    if (isFinal(view))
      return made() ? { ...step, view: { ...view, quiet: true } } : step;
    const skipped = statusLabel(view) === "Skipped";
    if (
      newest &&
      index === steps.length - 1 &&
      !skipped &&
      (isRead(view) || !WRITES.has(view.icon))
    )
      return {
        ...step,
        view: {
          ...view,
          chips: unmarked(view.chips),
          title: display.title.running,
          done: false,
          outcome: "success" as const,
        },
      };
    if (!isRead(view))
      return (running && !WRITES.has(view.icon)) || made()
        ? { ...step, view: { ...view, quiet: true } }
        : step;
    if (skipped || running || recovered || index < progress)
      return {
        ...step,
        view: {
          ...view,
          chips: unmarked(view.chips),
          quiet: true,
          outcome: "unknown" as const,
          note: skipped ? "Skipped" : "No result",
        },
      };
    return step;
  });
}

/** The row a closed line shows: the newest that came to something. What
 * failed for good leads, a cause before what it held up or undid. */
export const leadOf = <S>(
  rows: readonly S[],
  viewOf: (row: S) => StepView,
): S | undefined => {
  const loud = rows.filter((row) => isLoud(viewOf(row)));
  return (
    loud.findLast((row) => {
      const view = viewOf(row);
      return view.tool !== "run_code" && statusLabel(view) !== "Skipped";
    }) ??
    loud.at(-1) ??
    rows.findLast((row) => {
      const view = viewOf(row);
      return !view.quiet && view.outcome !== "failed";
    }) ??
    rows.findLast((row) => !viewOf(row).quiet) ??
    rows.at(-1)
  );
};
