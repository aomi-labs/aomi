// @vitest-environment jsdom
// The pinned posthog-js SDK itself, not a recorder: what leaves the page after
// every property the SDK adds on its own.
import { act, cleanup, renderHook } from "@testing-library/react";
import posthog, { type CaptureResult } from "posthog-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sent: CaptureResult[] = [];

beforeEach(() => {
  // No event reaches the network.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
  vi.stubGlobal("XMLHttpRequest", undefined);
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps every URL to utm parameters and never geolocates, also after a sign-out", async () => {
  window.history.replaceState(
    null,
    "",
    "/?utm_source=google&utm_campaign=c1&gclid=click-1&thread=t-secret&wallet=0xabc#frag",
  );
  localStorage.setItem("aomi-cookie-consent", "accepted");
  const analytics = await import("./analytics");
  posthog.on("eventCaptured", (event: CaptureResult) => void sent.push(event));
  renderHook(() =>
    analytics.useProductAnalytics({
      token: "phc_test",
      app: "portal",
      excluded: () => false,
    }),
  );
  await vi.waitFor(() => expect(posthog.__loaded).toBe(true));
  await act(async () => {});

  posthog.capture("first");
  analytics.identifyAccount({ kind: "user", id: "acct_1" });
  await act(async () => {});
  // Signing out resets the SDK, which drops everything it had registered.
  analytics.identifyAccount(null);
  await act(async () => {});
  posthog.capture("signed_out");

  expect(sent.map((event) => event.event)).toEqual(
    expect.arrayContaining(["first", "$identify", "signed_out"]),
  );
  for (const event of sent) {
    const payload = JSON.stringify(event);
    expect(payload, event.event).not.toContain("t-secret");
    expect(payload, event.event).not.toContain("0xabc");
    expect(payload, event.event).not.toContain("click-1");
    expect(payload, event.event).not.toContain("frag");
    expect(event.properties, event.event).toMatchObject({
      app: "portal",
      $geoip_disable: true,
    });
  }
  expect(sent[0]!.properties.$session_entry_url).toBe(
    "http://localhost:3000/?utm_source=google&utm_campaign=c1",
  );
});
