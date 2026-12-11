import { describe, expect, it, vi } from "vitest";

import { dedupUuid, posthogBatch, sendAccountAnalytics } from "./posthog";

const signedIn = {
  event: "signed_in" as const,
  distinctId: "account-1",
  dedupKey: "signed_in:session-1",
  timestamp: new Date("2026-12-07T10:00:00Z"),
  properties: { method: "evm_wallet" },
};

describe("PostHog account events", () => {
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
});
