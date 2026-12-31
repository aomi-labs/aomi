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
  /**
   * Edge's country answer: a response, or a function giving one (it may never
   * settle, or throw). Unset, Edge knows no country.
   */
  const edge: {
    country: (init?: RequestInit) => Promise<Response> | Response;
  } = { country: () => new Response(null, { status: 204 }) };
  // This site's own Edge, kept apart from what goes to PostHog.
  const country = vi.fn(async (init?: RequestInit) => edge.country(init));
  const fetch = vi.fn(async (url: unknown, init?: RequestInit) => {
    if (url === "/api/analytics/country") return country(init);
    return posthog(url, init);
  });
  const posthog = vi.fn(async (_url: unknown, init?: RequestInit) => {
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
    edge,
    country,
    /** What reached PostHog; the country request to Edge is `country`. */
    fetch: posthog,
    beacon,
    names: () => sent.map((e) => e.event),
  };
}
