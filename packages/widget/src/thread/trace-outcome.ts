import type { CommitView, Event } from "@aomi-labs/client";
import {
  parseRecord,
  type TraceItem as TraceRow,
} from "@aomi-labs/client/trace";
import type { TaskRunState } from "@aomi-labs/react";
import { burstFailed, type DisplayToolPart } from "./trace-burst";
import { transcriptAgent } from "./working-agent";

type TraceItem = TraceRow<DisplayToolPart, TaskRunState>;
type Commit = Pick<
  CommitView,
  "commit_id" | "stage_id" | "chain_family" | "state" | "batch"
>;

/** Whether the row still says it failed. A failed try that a later step made
 * good is no longer one. */
function itemsFailed(items: readonly TraceItem[]): boolean {
  return (
    burstFailed(
      items.filter((item) => item.kind === "tool" || item.kind === "read"),
    ) ||
    items.some(
      (item) =>
        item.kind === "agent" &&
        ["failed", "stalled", "cancelled"].includes(
          (item.run ?? transcriptAgent(item.agentId, item.tool)).status,
        ),
    )
  );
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
 * reader rejected nothing, and every transaction it staged is confirmed. Only
 * then does the mark become a star.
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
  if (itemsFailed(items)) return false;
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
