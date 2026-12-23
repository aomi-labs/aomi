import { describe, expect, it } from "vitest";

import {
  collectAccountAnalytics,
  createdThisRequest,
  noteCreatedAccount,
  recordAccountAnalytics,
  signInMethod,
} from "./analytics";

const event = {
  event: "signed_in" as const,
  distinctId: "account",
  dedupKey: "signed_in:session",
  timestamp: new Date(0),
  properties: { method: "evm_wallet" },
};

describe("account analytics", () => {
  it("records only inside a collection scope", async () => {
    recordAccountAnalytics(event);
    const { result, events } = await collectAccountAnalytics(async () => {
      recordAccountAnalytics(event);
      return "served";
    });
    expect(result).toBe("served");
    expect(events).toEqual([event]);
  });

  it("remembers what this request created, and only this request", async () => {
    noteCreatedAccount("outside");
    await collectAccountAnalytics(async () => {
      noteCreatedAccount("user-1");
      expect(createdThisRequest("user-1")).toBe(true);
      expect(createdThisRequest("outside")).toBe(false);
    });
    await collectAccountAnalytics(async () => {
      expect(createdThisRequest("user-1")).toBe(false);
    });
  });

  it.each([
    ["/siwe/verify", "evm_wallet"],
    ["/siws/verify", "solana_wallet"],
    ["/aomi/provider/exchange", "provider"],
    ["/callback/github", "social"],
    ["/anything/else", "other"],
    [undefined, "other"],
  ])("names the sign-in method of %s as %s", (path, method) => {
    expect(signInMethod(path)).toBe(method);
  });
});
