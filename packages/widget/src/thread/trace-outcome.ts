import type { CommitView, Event } from "@aomi-labs/client";
import {
  parseRecord,
  stepOutcome,
  type TraceItem as TraceRow,
} from "@aomi-labs/client/trace";
import type { TaskRunState } from "@aomi-labs/react";
import type { DisplayToolPart } from "./trace-burst";
import { transcriptAgent } from "./working-agent";

type TraceItem = TraceRow<DisplayToolPart, TaskRunState>;
type Commit = Pick<
  CommitView,
  "commit_id" | "stage_id" | "chain_family" | "state" | "batch"
>;

/** Whether a row shows a failure, including saved-output reads and children. */
function itemFailed(item: TraceItem): boolean {
  switch (item.kind) {
    case "tool":
      return stepOutcome(item.tool.display, item.tool.result) === "failed";
    case "read":
      return item.parts.some(
        (part) => stepOutcome(part.display, part.result) === "failed",
      );
    case "agent":
      return ["failed", "stalled", "cancelled"].includes(
        (item.run ?? transcriptAgent(item.agentId, item.tool)).status,
      );
    default:
      return false;
  }
}

/** The stage IDs a tool step may have staged. Both families count from 1, so
 * the record's own fields name the family: EVM has a chain, Solana a cluster. */
function stagedIds(item: TraceItem): string[] {
  if (item.kind !== "tool") return [];
  const result = parseRecord(item.tool.result);
  const id = result?.pending_tx_id;
  if (id == null) return [];
  if (result?.cluster != null) return [`svm:${id}`];
  if (result?.chain_id != null) return [`evm:${id}`];
  return [`evm:${id}`, `svm:${id}`];
}

/**
 * Whether a finished turn did what it set out to do: no step failed, the
 * reader rejected nothing, and every transaction it staged is confirmed. The
 * header's mark and its words both come from this one answer.
 */
export function traceSucceeded({
  items,
  commits = [],
  events = [],
  turnIds = [],
}: {
  items: readonly TraceItem[];
  commits?: readonly Commit[];
  events?: readonly Event[];
  turnIds?: readonly string[];
}): boolean {
  if (items.some(itemFailed)) return false;
  if (
    events.some(
      (event) =>
        event.type === "action" &&
        event.state === "rejected" &&
        event.turn_id != null &&
        turnIds.includes(event.turn_id),
    )
  )
    return false;
  // A model turn may be complete before its wallet decision arrives.
  const open = commits.filter((commit) => commit.state !== "confirmed");
  if (!open.length) return true;
  const staged = new Set(items.flatMap(stagedIds));
  return !open.some(
    (commit) =>
      staged.has(commit.stage_id) ||
      turnIds.includes(
        `broadcast-terminal:${commit.batch?.batch_id ?? commit.commit_id}`,
      ),
  );
}
