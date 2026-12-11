// Edge is the trace boundary. It decides once whether a request's trace is
// sampled and starts the W3C trace that every Rust service continues. A caller's
// own trace headers never cross it, so no client chooses a trace id or forces
// sampling on.

/** Trace headers a caller may send; Edge drops all of them. */
const CALLER_TRACE_HEADERS = ["traceparent", "tracestate", "baggage"] as const;

/** Share of requests whose traces are sampled at the Edge boundary. */
export const TRACE_SAMPLE_RATIO = 0.1;

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A fresh root `traceparent` with random trace and parent ids, sampled at `ratio`. */
export function rootTraceparent(ratio = TRACE_SAMPLE_RATIO): string {
  const ids = crypto.getRandomValues(new Uint8Array(24));
  // An all-zero id is invalid; one random byte is never zero.
  ids[15] |= 1;
  ids[23] |= 1;
  const sampled = ratio >= 1 || (ratio > 0 && Math.random() < ratio);
  return `00-${hex(ids.subarray(0, 16))}-${hex(ids.subarray(16))}-${sampled ? "01" : "00"}`;
}

/** `request` with the caller's trace headers replaced by a new root trace. */
export function startTrace(request: Request): Request {
  const headers = new Headers(request.headers);
  for (const name of CALLER_TRACE_HEADERS) headers.delete(name);
  headers.set("traceparent", rootTraceparent());
  return new Request(request, { headers });
}
