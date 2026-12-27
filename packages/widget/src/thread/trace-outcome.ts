import type { CommitView, Event } from "@aomi-labs/client";
import {
  parseRecord,
  stepOutcome,
  type TraceItem as TraceRow,
  type TraceToolPart,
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

/** A known read tool with the display the host gives it. Failed package actions
 * can default to contract-read or search, so the name alone is not enough. */
function isResearchRead(
  item: TraceRow<TraceToolPart, TaskRunState>,
): item is Extract<typeof item, { kind: "tool" }> {
  if (item.kind !== "tool" || item.tool.display?.tier !== 3) return false;
  const { icon } = item.tool.display;
  switch (item.tool.toolName) {
    case "evm_call":
      return icon === "glyph:contract-read";
    case "portfolio_read":
      return ["glyph:coins", "glyph:wallet", "glyph:contract-read"].includes(
        icon,
      );
    case "web_search":
    case "web_fetch":
      return icon === "glyph:globe";
    case "search_tokens":
    case "price_history":
      return icon === "glyph:search";
    default:
      return false;
  }
}

/** A failed lookup, which another source can make up for. A failed transaction
 * or signature never is one. */
export const researchFailed = (item: TraceRow<TraceToolPart, TaskRunState>) =>
  isResearchRead(item) &&
  stepOutcome(item.tool.display, item.tool.result) === "failed";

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
 * Whether a finished turn did what it set out to do: no step failed, except a
 * lookup that a later lookup made up for, the reader rejected nothing, and every transaction it staged is confirmed. The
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
  const lastRead = items.findLastIndex(
    (item) => isResearchRead(item) && !researchFailed(item),
  );
  if (
    items.some(
      (item, index) =>
        itemFailed(item) && !(researchFailed(item) && index < lastRead),
    )
  )
    return false;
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
