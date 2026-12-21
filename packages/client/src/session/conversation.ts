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

/** Active conversation derived from the append-only event ledger. A `branch`
 * event (Edit or Rerun) removes a user message and everything after it.
 * Removed events remain in SessionSnapshot.events for receipts and audit.
 */
export function projectConversationEvents(events: readonly Event[]): Event[] {
  let active: Event[] = [];
  const removedKeys = new Set<string>();
  const removedTurns = new Set<string>();
  const interruptedTurns = new Set<string>();
  for (const event of events) {
    if (event.type === "branch") {
      for (const key of event.removed_message_keys) removedKeys.add(key);
      for (const turn of event.removed_turn_ids) removedTurns.add(turn);
      // Wallet results resume under their own turn ID, including after a
      // rerun. Remove those turns with their parent, keeping the raw ledger.
      const owners = new Map<string, string>();
      for (const previous of active) projectCommitEvent(previous, owners);
      for (const [callback, parent] of owners)
        if (removedTurns.has(parent)) removedTurns.add(callback);
      // Branches from the first release kept the user message, with new text
      // and the new run's turn, instead of removing it.
      const legacy = !event.removed_message_keys.includes(
        event.user_message_key,
      );
      active = active.flatMap((previous) => {
        if (
          legacy &&
          previous.type === "message" &&
          previous.sender === "user" &&
          previous.message_key === event.user_message_key
        ) {
          return [
            { ...previous, content: event.content, turn_id: event.turn_id },
          ];
        }
        return hidden(previous) ? [] : [previous];
      });
      continue;
    }
    if (hidden(event)) continue;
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
  return active;

  function hidden(event: Event): boolean {
    return Boolean(
      (event.turn_id && removedTurns.has(event.turn_id)) ||
      (event.type === "message" &&
        event.message_key &&
        removedKeys.has(event.message_key)),
    );
  }
}

export function conversationMessages(events: readonly Event[]): MessageEvent[] {
  const messages = new Map<string, MessageEvent>();
  for (const event of projectConversationEvents(events)) {
    if (event.type === "message")
      messages.set(event.message_key ?? event.event_id, event);
  }
  return [...messages.values()];
}
