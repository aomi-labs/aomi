import type { DisplayChip } from "../agent/types";
import { stepOutcome } from "./display";
import { isFailedStep, isFinished, type TraceItem } from "./items";
import { chipKey, isFound, subjectOf, type StepView } from "./rows";
import type { TraceRun, TraceToolPart } from "./types";

/**
 * Trying again is part of the work, so a trace says what the work came to.
 * A signature or a sent transaction that went wrong always shows, and so does
 * something that was to be saved, sent or run and never was.
 */

type Failure = Pick<StepView, "icon" | "chips">;

/** A signature, or a transaction the host has its own word for ("Reverted").
 * Code that didn't pass its check and a source that is down have one too, and
 * theirs end nothing. */
const isFinal = ({ icon, chips }: Failure): boolean =>
  icon === "glyph:sign" ||
  (icon !== "glyph:code" &&
    chips.some(
      (chip) =>
        chip.kind === "status" &&
        chip.status === "failed" &&
        !["Failed", "Unavailable"].includes(chip.label),
    ));

/** What a step was to leave behind: a schedule, a workflow or its run, an
 * order. Nothing read later makes up for it. */
const WRITES = new Set(["glyph:clock", "glyph:workflow", "glyph:send"]);

const isLoud = (view: StepView): boolean =>
  isFinal(view) || WRITES.has(view.icon);

const argsOf = ({ argsText, args }: TraceToolPart) => {
  const text = argsText ?? JSON.stringify(args);
  return ["undefined", "null", "{}", ""].includes(text ?? "")
    ? undefined
    : text;
};

/** The same call again: the same input, or the same words about the same
 * chain, target and amounts. */
function isRetry(failed: TraceToolPart, later: TraceToolPart): boolean {
  if (failed.toolName !== later.toolName) return false;
  const args = argsOf(failed);
  if (args && args === argsOf(later)) return true;
  const [a, b] = [failed.display, later.display];
  if (!a || !b || a.title.done !== b.title.done) return false;
  const said = a.chips.filter((chip) => chip.kind !== "status");
  const again = new Set(b.chips.map(chipKey));
  return (
    said.length > 0 &&
    subjectOf(a) === subjectOf(b) &&
    said.every((chip) => !isFound(chip) || again.has(chipKey(chip)))
  );
}

/** It came to something a person would call progress. */
export const hasWorked = (item: TraceItem): boolean =>
  item.kind === "tool" &&
  isFinished(item.tool) &&
  !item.tool.display?.quiet &&
  stepOutcome(item.tool.display, item.tool.result) === "success";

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
      (item.tool.display && isFinal(item.tool.display))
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

/** Later work can only stand in for a read. */
const READ_TIER = 2;

const unmarked = (chips: readonly DisplayChip[]) =>
  chips.filter((chip) => chip.kind !== "status");

/**
 * How failures read in one burst. The step the turn is on may still be tried
 * again, so it keeps working. One the work went on without says so quietly.
 * What is left when the turn ends has failed.
 */
export function settleFailures<S extends { view: StepView }>(
  steps: readonly S[],
  {
    running = false,
    newest = running,
    recovered = false,
  }: {
    /** The turn still works. */
    running?: boolean;
    /** The turn is on this burst's last step. */
    newest?: boolean;
    /** Something after this burst succeeded. */
    recovered?: boolean;
  } = {},
): S[] {
  const progress = steps.findLastIndex(
    ({ view }) => view.done && !view.quiet && view.outcome === "success",
  );
  return steps.map((step, index) => {
    const { view } = step;
    const { display } = view;
    if (!view.done || view.outcome !== "failed" || !display || isFinal(view))
      return step;
    const calm = { ...view, chips: unmarked(view.chips) };
    if (newest && index === steps.length - 1)
      return {
        ...step,
        view: {
          ...calm,
          title: display.title.running,
          done: false,
          outcome: "success" as const,
        },
      };
    if (WRITES.has(view.icon)) {
      const made = steps
        .slice(index + 1)
        .some(
          (later) =>
            later.view.icon === view.icon && later.view.outcome === "success",
        );
      if (!made) return step;
    }
    if (
      running ||
      (display.tier >= READ_TIER && (recovered || index < progress))
    )
      return {
        ...step,
        view: {
          ...calm,
          title: display.title.done,
          quiet: true,
          outcome: "unknown" as const,
          note: "No result",
        },
      };
    return step;
  });
}

/** The row a closed line shows: the newest that came to something. A
 * signature, a transaction or a save that went wrong always leads. */
export const leadOf = <S>(
  rows: readonly S[],
  viewOf: (row: S) => StepView,
): S | undefined =>
  rows.findLast((row) => {
    const view = viewOf(row);
    return view.outcome === "failed" && isLoud(view);
  }) ??
  rows.findLast((row) => {
    const view = viewOf(row);
    return !view.quiet && view.outcome !== "failed";
  }) ??
  rows.findLast((row) => !viewOf(row).quiet) ??
  rows.at(-1);
