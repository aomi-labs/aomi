import { describe, expect, it, vi } from "vitest";

import { analyticsAccepted, dedupUuid, posthogBatch, sendAccountAnalytics } from "./posthog";

const signedIn = {
  event: "signed_in" as const,
  distinctId: "account-1",
  dedupKey: "signed_in:session-1",
  timestamp: new Date("2026-12-07T10:00:00Z"),
  properties: { method: "evm_wallet" },
};

describe("PostHog account events", () => {
  it.each([
    ["__Host-aomi-analytics-consent=accepted", true],
    ["session=1; __Host-aomi-analytics-consent=accepted", true],
    ["__Host-aomi-analytics-consent=declined", false],
    ["__Host-aomi-analytics-consent=", false],
    // What a sibling subdomain could set for this host.
    ["aomi-analytics-consent=accepted", false],
    [undefined, false],
  ])("reads consent from the cookie %s as %s", (cookie, accepted) => {
    const request = new Request("https://aomi.chat/", { headers: cookie ? { cookie } : {} });
    expect(analyticsAccepted(request)).toBe(accepted);
  });

  it("derives one valid UUID per deduplication key", async () => {
    const uuid = await dedupUuid("signed_in:session-1");
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await dedupUuid("signed_in:session-1")).toBe(uuid);
    expect(await dedupUuid("signed_in:session-2")).not.toBe(uuid);
  });

  it("sends a replayed event with the same uuid and timestamp", async () => {
    const first = (await posthogBatch("phc", "staging", [signedIn])) as { batch: object[] };
    const replay = (await posthogBatch("phc", "staging", [{ ...signedIn }])) as { batch: object[] };
    expect(replay.batch).toEqual(first.batch);
    expect(first.batch[0]).toMatchObject({
      event: "signed_in",
      uuid: await dedupUuid("signed_in:session-1"),
      distinct_id: "account-1",
      timestamp: "2026-12-07T10:00:00.000Z",
      properties: {
        method: "evm_wallet",
        environment: "staging",
        $lib: "aomi-edge",
        $geoip_disable: true,
        $ip: null,
      },
    });
  });

  it("sends nothing without a project token or events, and never throws", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("PostHog unreachable");
    });
    await sendAccountAnalytics(undefined, "staging", [signedIn], fetchImpl);
    await sendAccountAnalytics("phc", "staging", [], fetchImpl);
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(sendAccountAnalytics("phc", "staging", [signedIn], fetchImpl)).resolves.toBeUndefined();
    const request = fetchImpl.mock.calls[0]![0] as unknown as Request;
    expect(request.url).toBe("https://us.i.posthog.com/batch/");
  });

  it("logs a refused or failed delivery without the token or the account", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await sendAccountAnalytics("phc_secret", "staging", [signedIn], async () => new Response("", { status: 401 }));
    await sendAccountAnalytics("phc_secret", "staging", [signedIn], async () => {
      throw new TypeError("network");
    });
    await sendAccountAnalytics("phc_secret", "staging", [signedIn], async () => new Response("{}"));
    expect(warn.mock.calls.map((call) => call[0])).toEqual([
      "analytics_delivery_failed status=401 events=signed_in",
      "analytics_delivery_failed error=TypeError events=signed_in",
    ]);
    warn.mockRestore();
  });
});
