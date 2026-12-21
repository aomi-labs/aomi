import type { Event, MessageEvent } from "../agent/types";
import { isMessageReview } from "../commit-lifecycle";
import type { CommitController, CommitReview, CommitView } from "../commits";

/** The admission owns a wallet callback. Later per-member receipts reuse
 * the tool name, but cannot move the callback onto a different turn. */
export function projectCommitEvent(
  event: Event,
  owners: Map<string, string>,
  controller?: CommitController,
) {
  if (event.type !== "message" && event.type !== "tool_complete") return;
  const tool = event.tool_name?.split("::").at(-1) ?? "";
  const native =
    /^(?:run_workflow|commit_txs|(?:evm|svm)_commit_(?:txs|tx|ix|message))$/.test(
      tool,
    );
  // A package keeps its own tool name. Only a host-rendered signing
  // result can attach a package callback to this turn.
  if (
    !native &&
    (event.type !== "message" || event.display?.icon !== "glyph:sign")
  )
    return;
  if (
    event.type === "message" &&
    (!event.tool_result || event.sender !== "agent")
  )
    return;
  let raw: unknown;
  try {
    raw =
      event.type === "message"
        ? JSON.parse(event.tool_result![1])
        : event.result;
  } catch {
    return;
  }
  if (!raw || typeof raw !== "object") return;
  const admission = raw as {
    commits?: CommitView[];
    reviews?: Record<string, CommitReview>;
    status?: string;
    batch?: CommitView["batch"];
    commit_id?: string;
  };
  if (admission.commits != null && !Array.isArray(admission.commits)) return;
  if (!native) {
    // Use the durable page for wallet state. Package JSON must never
    // populate the controller or substitute its own review.
    const view = admission.commits?.[0];
    if (
      admission.status !== "pending_approval" ||
      admission.commits?.length !== 1 ||
      !view ||
      !isMessageReview(view.review?.request) ||
      view.batch
    )
      return;
  }
  if (Array.isArray(admission.commits)) {
    if (native && controller) {
      for (const [id, review] of Object.entries(admission.reviews ?? {}))
        controller.ingestReview(id, review);
      for (const view of admission.commits)
        if (view?.commit_id) controller.ingest(view);
    }
  } else if (
    tool === "run_workflow" ||
    (admission.status !== undefined &&
      !["commit_staged", "pending_approval"].includes(admission.status))
  )
    return;
  if (!event.turn_id) return;
  for (const entry of admission.commits ?? [admission]) {
    const id = entry?.batch?.batch_id ?? entry?.commit_id;
    if (typeof id !== "string" || !id) continue;
    const turn = "broadcast-terminal:" + id;
    if (!owners.has(turn)) owners.set(turn, event.turn_id);
  }
}

/** Map each wallet callback turn (`broadcast-terminal:<id>`) to its admitting turn. */
export function commitCallbackOwners(
  events: readonly Event[],
): Map<string, string> {
  const owners = new Map<string, string>();
  for (const event of events) projectCommitEvent(event, owners);
  return owners;
}

/** A rerun also removes wallet callbacks, including callbacks that
 * spawned another commit or arrived after the branch. Keep the raw ledger. */
export function removedTurnIds(events: readonly Event[]): Set<string> {
  const removed = new Set<string>();
  for (const event of events)
    if (event.type === "branch")
      for (const turn of event.removed_turn_ids) removed.add(turn);
  if (!removed.size) return removed;
  const owners = commitCallbackOwners(events);
  const children = new Map<string, string[]>();
  for (const [callback, parent] of owners) {
    const list = children.get(parent) ?? [];
    list.push(callback);
    children.set(parent, list);
  }
  // Set iteration visits newly added descendants once, even in a cycle.
  for (const turn of removed)
    for (const child of children.get(turn) ?? []) removed.add(child);
  return removed;
}

/** Active conversation projected from the append-only event ledger. */
export function projectConversationEvents(events: readonly Event[]): Event[] {
  const active: Event[] = [];
  const removedKeys = new Set<string>();
  const removedTurns = removedTurnIds(events);
  const interruptedTurns = new Set<string>();
  for (const event of events) {
    if (event.type === "branch") {
      for (const key of event.removed_message_keys) removedKeys.add(key);
      // Older edits kept the original user row and replaced its text and turn.
      if (!event.removed_message_keys.includes(event.user_message_key)) {
        const index = active.findIndex(
          (e) =>
            e.type === "message" &&
            e.sender === "user" &&
            e.message_key === event.user_message_key,
        );
        const previous = active[index];
        if (previous?.type === "message")
          active[index] = {
            ...previous,
            content: event.content,
            turn_id: event.turn_id,
          };
      }
      continue;
    }
    if (event.type === "turn_state_changed" && event.turn_id) {
      if (
        interruptedTurns.has(event.turn_id) &&
        (event.state === "processing" || event.state === "awaiting_action")
      )
        continue;
      if (event.state === "interrupted") interruptedTurns.add(event.turn_id);
    }
    if (
      event.type === "message" &&
      event.is_streaming &&
      event.turn_id &&
      interruptedTurns.has(event.turn_id)
    )
      continue;
    active.push(event);
  }
  if (!removedTurns.size && !removedKeys.size) return active;
  return active.filter(
    (event) =>
      !(event.turn_id && removedTurns.has(event.turn_id)) &&
      !(
        event.type === "message" &&
        event.message_key &&
        removedKeys.has(event.message_key)
      ),
  );
}

export function conversationMessages(events: readonly Event[]): MessageEvent[] {
  const messages = new Map<string, MessageEvent>();
  for (const event of projectConversationEvents(events)) {
    if (event.type === "message")
      messages.set(event.message_key ?? event.event_id, event);
  }
  return [...messages.values()];
}
