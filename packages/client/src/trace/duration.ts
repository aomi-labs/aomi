import type { Event } from "../agent/types";
export const phaseTimeMs = (value: string | number | undefined): number => {
  if (typeof value === "number") return value < 1e12 ? value * 1_000 : value;
  if (typeof value !== "string") return 0;
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? numeric < 1e12
      ? numeric * 1_000
      : numeric
    : Date.parse(value);
};

/** Sum persisted processing intervals; awaiting wallet approval pauses time. */
export function activeWorkDurationMs(
  events: readonly Event[],
  turnIds: readonly string[],
  nowMs: number,
  /** Clip to one segment of a turn a follow-up split. */
  bounds: { start?: number; end?: number } = {},
): number | null {
  const ids = new Set(turnIds);
  const started = new Map<string, number>();
  let total = 0;
  let observed = false;
  const span = (from: number, to: number) =>
    Math.max(
      0,
      Math.min(to, bounds.end ?? to) - Math.max(from, bounds.start ?? from),
    );
  for (const event of events) {
    if (
      (event.type !== "turn_state_changed" &&
        !(event.type === "commit_admitted" && event.wait)) ||
      !event.turn_id ||
      !ids.has(event.turn_id)
    )
      continue;
    const at = phaseTimeMs(event.occurred_at);
    if (!Number.isFinite(at) || at <= 0) continue;
    if (event.type === "turn_state_changed" && event.state === "processing") {
      observed = true;
      if (!started.has(event.turn_id)) started.set(event.turn_id, at);
    } else {
      const from = started.get(event.turn_id);
      if (from !== undefined) total += span(from, at);
      started.delete(event.turn_id);
    }
  }
  for (const from of started.values()) total += span(from, nowMs);
  return observed ? total : null;
}
