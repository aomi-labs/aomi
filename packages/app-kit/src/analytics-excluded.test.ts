// @vitest-environment jsdom
// The pinned posthog-js SDK, as in analytics-sdk.test.ts. A file of its own:
// the SDK is one instance per page and keeps its first options.
import { act, renderHook } from "@testing-library/react";
import posthog, { type CaptureResult } from "posthog-js";
import { expect, it, vi } from "vitest";

it("never names an excluded page the visitor came from, and bounds the campaign", async () => {
  // No event reaches the network.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("{}")),
  );
  vi.stubGlobal("XMLHttpRequest", undefined);
  vi.spyOn(document, "referrer", "get").mockReturnValue(
    "http://localhost:3000/b/bld_private1?cap=x#k",
  );
  window.history.replaceState(
    null,
    "",
    `/pricing?utm_source=${"s".repeat(500)}&utm_email=someone@example.com`,
  );
  localStorage.setItem("aomi-cookie-consent", "accepted");
  const analytics = await import("./analytics");
  const events: CaptureResult[] = [];
  posthog.on(
    "eventCaptured",
    (event: CaptureResult) => void events.push(event),
  );
  renderHook(() =>
    analytics.useProductAnalytics({
      token: "phc_test",
      app: "landing",
      excluded: (location) => location.pathname.startsWith("/b/"),
    }),
  );
  await vi.waitFor(() => expect(posthog.__loaded).toBe(true));
  await act(async () => {});
  // Through an excluded page inside the app: its own pageview is dropped, and
  // the next one must not name it as the previous page.
  window.history.pushState(null, "", "/b/bld_private2");
  await act(async () => {});
  window.history.pushState(null, "", "/docs");
  await act(async () => {});
  analytics.identifyAccount({ kind: "user", id: "acct_1" });
  await act(async () => {});

  expect(events.map((event) => event.event)).toEqual([
    "$pageview",
    "$pageview",
    "$identify",
  ]);
  const payload = JSON.stringify(events);
  expect(payload).not.toContain("bld_private");
  expect(payload).not.toContain("someone@example.com");
  expect(payload).not.toContain("s".repeat(201));
  expect(events[0]!.properties).toMatchObject({
    $referrer: "http://localhost:3000/",
    $pathname: "/pricing",
    utm_source: "s".repeat(200),
  });
  expect(events[1]!.properties).toMatchObject({
    $pathname: "/docs",
    $prev_pageview_pathname: "/",
  });
});
