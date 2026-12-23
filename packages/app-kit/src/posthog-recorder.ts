// Test support: what the pinned posthog-js SDK puts on the network.
import { vi } from "vitest";

export type SentEvent = {
  event: string;
  distinct_id?: string;
  properties: Record<string, unknown>;
};

/**
 * Answers every request in the page and records its events. Install before
 * the SDK is first imported: it keeps the `fetch` it finds then.
 */
export function recordPostHog() {
  const sent: SentEvent[] = [];
  const network = { status: 200 };
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as
      | SentEvent
      | { batch: SentEvent[] };
    sent.push(...("batch" in body ? body.batch : [body]));
    return new Response("{}", { status: network.status });
  });
  const beacon = vi.fn(() => true);
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("XMLHttpRequest", undefined);
  Object.defineProperty(navigator, "sendBeacon", {
    configurable: true,
    value: beacon,
  });
  return {
    sent,
    network,
    fetch,
    beacon,
    names: () => sent.map((e) => e.event),
  };
}
