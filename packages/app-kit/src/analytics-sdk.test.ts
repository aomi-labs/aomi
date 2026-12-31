// @vitest-environment jsdom
// The pinned posthog-js SDK itself, not a recorder: what leaves the page after
// every property the SDK adds on its own.
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { recordPostHog } from "./posthog-recorder";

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
  const { sent, names } = recordPostHog();
  const analytics = await import("./analytics");
  renderHook(() =>
    analytics.useProductAnalytics({
      token: "phc_test",
      app: "portal",
      excluded: () => false,
    }),
  );
  await vi.waitFor(() => expect(names()).toEqual(["$pageview"]));
  analytics.identifyAccount({ kind: "user", id: "acct_1" });
  await act(async () => {});
  // Signing out resets the SDK, which drops everything it had registered.
  analytics.identifyAccount(null);
  await act(async () => {});
  window.history.pushState(null, "", "/signed-out?thread=t-secret");
  await act(async () => {});

  expect(names()).toEqual(["$pageview", "$identify", "$pageview"]);
  for (const event of sent) {
    const payload = JSON.stringify(event);
    expect(payload, event.event).not.toContain("t-secret");
    expect(payload, event.event).not.toContain("0xabc");
    expect(payload, event.event).not.toContain("click-1");
    expect(payload, event.event).not.toContain("frag");
    expect(event.properties, event.event).toMatchObject({
      app: "portal",
      $geoip_disable: true,
      $ip: null,
    });
  }
  expect(sent[0]!.properties.$session_entry_url).toBe(
    "http://localhost:3000/?utm_source=google&utm_campaign=c1",
  );
});
