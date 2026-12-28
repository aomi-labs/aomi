import type { Event, EventPage } from "../agent/types";

const legacy = (event: Event) => event.event_id.startsWith("evt_legacy_");

/**
 * The cursor generation of a session's one durable sequence. `prepareEvents`
 * checks order and identity; this adds what only a durable epoch can say. A
 * rotation keeps the events and changes the cursor, and a durable page must
 * continue the sequence without a gap. Nothing changes until `commit`.
 */
export class StreamEpoch {
  private epoch?: string;
  private retired = new Set<string>();

  check(
    page: EventPage,
    streamThrough: number,
    currentRequest: boolean,
    replay: boolean,
  ): "stale" | "gap" | "resync" | undefined {
    // A request sent with the abandoned cursor cannot end an in-flight
    // replay, even if it happens to contain the next sequence.
    if (replay && !currentRequest) return "stale";
    const epoch = durable(page);
    if (!epoch) return undefined;
    if (this.retired.has(epoch)) return "stale";
    if (this.epoch && this.epoch !== epoch && !replay) return "resync";
    let next = streamThrough + 1;
    const fresh = page.events
      .filter((event) => !legacy(event) && event.sequence > streamThrough)
      .map((event) => event.sequence)
      .sort((a, b) => a - b);
    for (const sequence of fresh) {
      if (sequence > next) return "gap";
      if (sequence === next) next += 1;
    }
    return undefined;
  }

  commit(page: EventPage): void {
    const epoch = durable(page);
    if (!epoch) return;
    if (this.epoch && this.epoch !== epoch) this.retired.add(this.epoch);
    this.epoch = epoch;
  }
}

/** Older servers omit the epoch; a legacy-only read has no durable one. */
function durable({ stream_epoch }: EventPage) {
  return stream_epoch && stream_epoch !== "legacy" ? stream_epoch : undefined;
}
