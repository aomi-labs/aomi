import type { SessionAction as Action } from "../agent/types";

// The result endpoint returns Action.projection(), without event metadata.
// Mark only our temporary copy, never the wire object or a durable event.
const awaitingPosition = new WeakSet<Action>();

export function actionAcknowledgment(pending: Action, reply: Action): Action {
  if (
    reply?.type !== "action" ||
    reply.id !== pending.id ||
    reply.turn_id !== pending.turn_id ||
    reply.request?.type !== pending.request.type ||
    !Number.isSafeInteger(reply.revision) ||
    reply.revision <= pending.revision ||
    !["submitted", "completed", "rejected", "expired", "failed"].includes(
      reply.state,
    )
  )
    throw new TypeError("Invalid action acknowledgment");

  if (
    !["event_id", "sequence", "occurred_at"].some((key) =>
      Object.hasOwn(reply, key),
    )
  ) {
    const { event_id, sequence, occurred_at } = pending;
    const projected = { ...reply, event_id, sequence, occurred_at };
    awaitingPosition.add(projected);
    return projected;
  }

  // Also accept a full event. Partial metadata cannot establish a position.
  if (
    typeof reply.event_id !== "string" ||
    !reply.event_id.trim() ||
    !Number.isSafeInteger(reply.sequence) ||
    reply.sequence < pending.sequence ||
    !Number.isSafeInteger(reply.occurred_at)
  )
    throw new TypeError("Invalid action acknowledgment position");
  return reply;
}

/** The stream can supply the actual position for the acknowledged revision
 * once. Ordinary replays, including late replies, cannot replace it again. */
export function replacesAction(current: Action, next: Action): boolean {
  return (
    next.revision > current.revision ||
    (next.revision === current.revision &&
      awaitingPosition.has(current) &&
      !awaitingPosition.has(next) &&
      next.turn_id === current.turn_id &&
      next.state === current.state)
  );
}
