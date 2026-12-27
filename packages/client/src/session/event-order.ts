import type { Event, SessionAction } from "../agent/types";
import { replacesAction } from "./action-ack";

function invalidOrder(): never {
  throw new TypeError("Agent events are not monotonically ordered");
}

/** Preflight the entire page before publishing any event, commit or wallet.
 * Only pages advance streamThrough. A standalone action response can arrive
 * before the stream delivers the intervening events. */
export function prepareEvents(
  incoming: readonly Event[],
  streamThrough: number,
  history: readonly Event[],
  known: ReadonlySet<string>,
) {
  const events: Event[] = [];
  const seen = new Set<string>();
  const revisions = new Map<string, SessionAction>();
  const tail = history.at(-1)?.sequence ?? 0;
  let previousLegacy = 0;
  let sawStream = false;
  for (const raw of incoming) {
    if (raw.event_id.startsWith("evt_legacy_")) {
      if (seen.has(raw.event_id)) continue;
      if (
        sawStream ||
        raw.type !== "message" ||
        raw.turn_id !== null ||
        raw.event_id !== `evt_legacy_${raw.sequence}` ||
        !Number.isSafeInteger(raw.sequence) ||
        raw.sequence <= previousLegacy
      )
        invalidOrder();
      previousLegacy = raw.sequence;
      seen.add(raw.event_id);
      // A full replay may discover additional legacy rows before the stream.
      // Map positive DB IDs into the negative safe integers in session copies
      // only. Later backfills cannot shift a stream event or action response.
      if (!known.has(raw.event_id))
        events.push({
          ...raw,
          sequence: Number.MIN_SAFE_INTEGER + (raw.sequence - 1),
        });
      continue;
    }
    sawStream = true;
    const previous =
      raw.type === "action"
        ? (revisions.get(raw.id) ??
          history.find(
            (e): e is SessionAction => e.type === "action" && e.id === raw.id,
          ))
        : undefined;
    if (previous && raw.type === "action" && !replacesAction(previous, raw)) {
      // The stream has caught up with a standalone acknowledgment.
      if (
        previous.revision === raw.revision &&
        previous.event_id === raw.event_id
      )
        streamThrough = Math.max(streamThrough, previous.sequence);
      continue;
    }
    if (
      raw.event_id !== previous?.event_id &&
      (known.has(raw.event_id) || seen.has(raw.event_id))
    )
      continue;
    const { sequence } = raw;
    if (!Number.isSafeInteger(sequence) || sequence < 1) invalidOrder();

    // A delayed action revision may fill a gap or replace its own row,
    // but never move backwards or take another event's position.
    if (previous) {
      if (sequence < previous.sequence) invalidOrder();
    } else if (sequence <= streamThrough) {
      invalidOrder();
    }
    // Only a revision or a page catching up to an action reply needs a
    // collision check. The ordinary append path stays linear in page size.
    if (
      sequence !== previous?.sequence &&
      sequence <= Math.max(tail, streamThrough) &&
      (history.some((e) => e.sequence === sequence) ||
        events.some((e) => e.sequence === sequence))
    )
      invalidOrder();
    streamThrough = Math.max(streamThrough, sequence);
    if (raw.type === "action") revisions.set(raw.id, raw);
    seen.add(raw.event_id);
    events.push(raw);
  }
  return { events, streamThrough };
}
