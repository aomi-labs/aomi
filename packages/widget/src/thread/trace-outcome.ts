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

const ids = (family: string, values: readonly unknown[]) =>
  values.filter((id) => id != null).map((id) => `${family}:${id}`);

/** The records a tool step staged. Both families count from 1, so the result's
 * own fields name the family: EVM has a chain, Solana a cluster or
 * instructions, which are staged one by one. */
function stagedIds(item: TraceItem): string[] {
  if (item.kind !== "tool") return [];
  const result = parseRecord(item.tool.result);
  if (!result) return [];
  const instructions = [
    result.pending_ix_id,
    ...(Array.isArray(result.pending_ix_ids) ? result.pending_ix_ids : []),
    ...(Array.isArray(result.instructions)
      ? result.instructions.map((entry) => parseRecord(entry)?.pending_ix_id)
      : []),
  ];
  const transaction = [result.pending_tx_id];
  return [
    ...ids("svm", instructions),
    ...(result.chain_id == null ? ids("svm", transaction) : []),
    ...(result.cluster == null ? ids("evm", transaction) : []),
  ];
}

/** One Solana transaction can bundle several instructions: `svm:1,2,3`. */
function commitIds({ stage_id }: Commit): string[] {
  const [family, list] = stage_id.split(":");
  return list ? ids(family!, list.split(",")) : [stage_id];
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
      commitIds(commit).some((id) => staged.has(id)) ||
      turnIds.includes(
        `broadcast-terminal:${commit.batch?.batch_id ?? commit.commit_id}`,
      ),
  );
}
