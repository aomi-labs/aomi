import type { Event, EventPage } from "../agent/types";

function legacy(event: Event): boolean {
  // Before the flag was added the server used this reserved id prefix.
  return event.legacy === true || event.event_id.startsWith("evt_legacy_");
}

type PageResult =
  | { kind: "stale" | "gap" | "resync" }
  | { kind: "accepted"; events: Event[]; advance: boolean };

/**
 * There is one durable sequence per session. A cursor epoch rotation keeps
 * the events and changes the cursor, while pre-ledger history uses unrelated
 * message table ids. Validate a whole page before publishing any of it.
 */
export class EventLedger {
  head = 0;
  private historyHead = 0;
  private ids = new Set<string>();
  private epoch?: string;
  private retired = new Set<string>();

  accept(
    page: EventPage,
    currentRequest: boolean,
    replay: boolean,
  ): PageResult {
    // A request sent with the abandoned cursor cannot end an in-flight
    // replay, even if it happens to contain the next sequence.
    if (replay && !currentRequest) return { kind: "stale" };
    const epoch = page.stream_epoch;
    const durable = epoch && epoch !== "legacy";
    if (durable && this.retired.has(epoch)) return { kind: "stale" };
    const rotated = durable && this.epoch && this.epoch !== epoch;
    if (rotated && !replay) return { kind: "resync" };

    const sorted = [...page.events].sort(
      (a, b) =>
        Number(legacy(b)) - Number(legacy(a)) || a.sequence - b.sequence,
    );
    let historyHead = this.historyHead;
    let head = this.head;
    const events: Event[] = [];
    const actions = new Map<string, Event>();
    const ids = new Set<string>();
    for (const event of sorted) {
      if (this.ids.has(event.event_id) || ids.has(event.event_id)) continue;
      if (legacy(event)) {
        if (head || event.sequence <= historyHead) continue;
        historyHead = event.sequence;
      } else {
        // Older servers omit the epoch, can start at zero and allow gaps.
        const firstZero =
          !durable && event.sequence === 0 && !this.ids.size && !ids.size;
        if (!firstZero && event.sequence <= head) {
          if (durable || !page.terminal_turn) return { kind: "resync" };
          throw new TypeError("Agent events are not monotonically ordered");
        }
        if (durable && event.sequence !== head + 1) return { kind: "gap" };
        head = event.sequence;
      }
      ids.add(event.event_id);
      if (event.type === "action") actions.set(event.id, event);
      events.push(event);
    }

    if (rotated) this.retired.add(this.epoch!);
    if (durable) this.epoch = epoch;
    this.historyHead = historyHead;
    this.head = head;
    for (const id of ids) this.ids.add(id);
    const last = sorted.at(-1);
    // A concurrent poll or Start can arrive behind SSE. Its opaque cursor
    // must not roll back our read position. A cursorless replay may have
    // several pages of known events before it reaches the live edge.
    const advance =
      events.length > 0 ||
      (currentRequest &&
        (replay ||
          !last ||
          (legacy(last)
            ? !head && last.sequence === historyHead
            : last.sequence === head)));
    // Keep every revision's id for replay. Publish only the latest in this
    // page so a restored answer cannot briefly reopen its old prompt.
    return {
      kind: "accepted",
      events: actions.size
        ? events.filter(
            (event) =>
              event.type !== "action" || actions.get(event.id) === event,
          )
        : events,
      advance,
    };
  }
}
