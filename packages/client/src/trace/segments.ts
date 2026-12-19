import type { TraceItem } from "./items";
export type TraceSegment<T extends TraceItem = TraceItem> =
  | { kind: "text"; key: string; text: string }
  | { kind: "burst"; key: string; items: T[] };

export const isSignatureStep = (item: TraceItem | undefined) =>
  item?.kind === "tool" && item.tool.display?.icon === "glyph:sign";

const codeGroup = (item: TraceItem | undefined) =>
  item?.kind === "tool" ? item.tool.codeCallId : undefined;

/** Only renderers with a neutral group heading can combine wallet requests. */
export function traceSegments<T extends TraceItem>(
  items: readonly T[],
  groupWalletRequests = false,
): TraceSegment<T>[] {
  const segments: TraceSegment<T>[] = [];
  for (const item of items) {
    const last = segments.at(-1);
    if (item.kind === "note")
      segments.push({ kind: "text", key: item.key, text: item.text });
    else if (
      last?.kind === "burst" &&
      codeGroup(item) === codeGroup(last.items.at(-1)) &&
      (groupWalletRequests || !isSignatureStep(item)) &&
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
