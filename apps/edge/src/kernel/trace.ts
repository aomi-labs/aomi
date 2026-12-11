// Edge is the trace boundary. It starts the W3C trace, always sampled, that
// every Rust service continues. A caller's own trace headers never cross it,
// so no client chooses a trace id or its sampling.

/** Trace headers a caller may send; Edge drops all of them. */
const CALLER_TRACE_HEADERS = ["traceparent", "tracestate", "baggage"] as const;

const hex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** A fresh sampled root `traceparent` with random trace and parent ids. */
export function rootTraceparent(): string {
  const ids = crypto.getRandomValues(new Uint8Array(24));
  // An all-zero id is invalid; one random byte is never zero.
  ids[15] |= 1;
  ids[23] |= 1;
  return `00-${hex(ids.subarray(0, 16))}-${hex(ids.subarray(16))}-01`;
}

/** `request` with the caller's trace headers replaced by a new root trace. */
export function startTrace(request: Request): Request {
  const headers = new Headers(request.headers);
  for (const name of CALLER_TRACE_HEADERS) headers.delete(name);
  headers.set("traceparent", rootTraceparent());
  return new Request(request, { headers });
}
