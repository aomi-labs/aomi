import type { TraceItem } from "./items";
export type TraceSegment<T extends TraceItem = TraceItem> =
  | { kind: "text"; key: string; text: string }
  | { kind: "burst"; key: string; items: T[] };

export const isSignatureStep = (item: TraceItem | undefined) =>
  item?.kind === "tool" && item.tool.display?.icon === "glyph:sign";

/** Adjacent wallet requests share a burst, separate from ordinary steps. */
export function traceSegments<T extends TraceItem>(
  items: readonly T[],
): TraceSegment<T>[] {
  const segments: TraceSegment<T>[] = [];
  for (const item of items) {
    const last = segments.at(-1);
    if (item.kind === "note")
      segments.push({ kind: "text", key: item.key, text: item.text });
    else if (
      last?.kind === "burst" &&
      isSignatureStep(item) === isSignatureStep(last.items.at(-1))
    )
      last.items.push(item);
    else
      segments.push({
        kind: "burst",
        key: item.key,
        items: [item],
      });
  }
  return segments;
}
