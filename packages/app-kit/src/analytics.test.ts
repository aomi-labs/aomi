// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  analyticsUrl,
  campaignOf,
  sanitizeCapture,
  useCookieConsent,
} from "./analytics";

const never = () => false;

// The pinned SDK, replaced by a recorder: tests see what the module asks of it.
const posthog = vi.hoisted(() => {
  const state = { distinctId: "anon" };
  return {
    state,
    init: vi.fn(),
    set_config: vi.fn(),
    register: vi.fn(),
    register_once: vi.fn(),
    unregister: vi.fn(),
    capture: vi.fn(),
    identify: vi.fn((id: string) => void (state.distinctId = id)),
    reset: vi.fn(),
    get_distinct_id: vi.fn(() => state.distinctId),
    get_property: vi.fn(),
  };
});
vi.mock("posthog-js", () => ({ default: posthog }));

// Edge's country answer (here: none); the SDK above sends nothing itself.
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 204 })),
  );
});
// Past the SDK's import and Edge's country answer.
const flush = () =>
  act(async () => {
    await vi.dynamicImportSettled();
    await new Promise((done) => setTimeout(done, 0));
  });
afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  vi.resetModules();
  vi.clearAllMocks();
  Object.assign(posthog.state, { distinctId: "anon" });
  window.history.replaceState(null, "", "/");
});

describe("analytics URLs", () => {
  it("keeps only origin, path and utm parameters", () => {
    expect(
      analyticsUrl(
        "https://user:pw@aomi.dev/pricing?utm_source=x&code=secret&utm_campaign=y#cap=abc",
      ),
    ).toBe("https://aomi.dev/pricing?utm_source=x&utm_campaign=y");
    expect(analyticsUrl("not a url")).toBe("");
  });

  it("cleans every URL an event or its person properties carry", () => {
    const capture = sanitizeCapture(
      {
        event: "$pageview",
        properties: {
          $current_url: "http://localhost:3000/settings?token=t#x",
          $referrer: "https://partner.example/?email=a@b.c",
          $pathname: "/settings",
          $set_once: {
            $initial_current_url: "http://localhost:3000/?return_to=%2Flink",
          },
        },
        $set: { $current_url: "http://localhost:3000/?code=1" },
      },
      never,
    );
    expect(capture?.properties).toMatchObject({
      $current_url: "http://localhost:3000/settings",
      $referrer: "https://partner.example/",
      $pathname: "/settings",
      $set_once: { $initial_current_url: "http://localhost:3000/" },
    });
    expect(capture?.$set).toEqual({ $current_url: "http://localhost:3000/" });
  });

  it("reduces another Aomi site to its origin, and drops private campaign values", () => {
    const capture = sanitizeCapture(
      {
        event: "$pageview",
        properties: {
          $current_url:
            "http://localhost:3000/pricing?utm_source=x&utm_term=a%40b.c",
          $referrer: "https://aomi.dev/b/bld_private?utm_source=x",
          $session_entry_referrer: "https://staging.aomi.chat/chat/t-private",
          $initial_referrer: "https://notaomi.dev/post?id=1",
          utm_source: "x",
          utm_term: "a@b.c",
          $session_entry_utm_content: "https://aomi.chat/sign/private",
          first_utm_campaign: `pay-0x${"a".repeat(40)}`,
        },
      },
      never,
    );
    expect(capture?.properties).toEqual({
      $current_url: "http://localhost:3000/pricing?utm_source=x",
      $referrer: "https://aomi.dev/",
      $session_entry_referrer: "https://staging.aomi.chat/",
      $initial_referrer: "https://notaomi.dev/post",
      utm_source: "x",
    });
    expect(campaignOf("?utm_source=x&utm_term=a@b.c")).toEqual({
      utm_source: "x",
    });
  });

  it("drops every event on an excluded page", () => {
    window.history.replaceState(null, "", "/link/telegram?code=secret");
    const excluded = (location: Location) =>
      location.pathname.startsWith("/link/");
    expect(
      sanitizeCapture({ event: "$pageview", properties: {} }, excluded),
    ).toBeNull();
  });
});

describe("consent", () => {
  it("is pending until chosen and shared across hook instances", () => {
    const first = renderHook(() => useCookieConsent());
    const second = renderHook(() => useCookieConsent());
    expect(first.result.current.showBanner).toBe(true);
    act(() => first.result.current.acceptCookies());
    expect(second.result.current.consent).toBe("accepted");
    expect(localStorage.getItem("aomi-cookie-consent")).toBe("accepted");
  });
});

describe("the consent cookie Edge reads", () => {
  beforeEach(() => {
    document.cookie = "aomi-analytics-consent=; Path=/; Max-Age=0";
  });

  it("exists only while the choice is accept", () => {
    const { result } = renderHook(() => useCookieConsent());
    expect(document.cookie).toBe("");
    act(() => result.current.acceptCookies());
    expect(document.cookie).toBe("aomi-analytics-consent=accepted");
    act(() => result.current.declineCookies());
    expect(document.cookie).toBe("");
  });

  it("follows a choice made before the cookie existed", () => {
    localStorage.setItem("aomi-cookie-consent", "accepted");
    renderHook(() => useCookieConsent());
    expect(document.cookie).toBe("aomi-analytics-consent=accepted");
    cleanup();
    localStorage.setItem("aomi-cookie-consent", "declined");
    renderHook(() => useCookieConsent());
    expect(document.cookie).toBe("");
  });
});

describe("loading PostHog", () => {
  async function render(consent: string | null, path = "/") {
    if (consent) localStorage.setItem("aomi-cookie-consent", consent);
    window.history.replaceState(null, "", path);
    const analytics = await import("./analytics");
    const hook = renderHook(() =>
      analytics.useProductAnalytics({
        token: "phc_test",
        app: "portal",
        excluded: (location) => location.pathname.startsWith("/link/"),
      }),
    );
    await flush();
    return { ...analytics, hook };
  }

  it("loads nothing before consent, after a decline or on an excluded page", async () => {
    await render(null);
    await render("declined");
    expect(document.cookie).toBe("");
    await render("accepted", "/link/telegram?code=secret");
    expect(posthog.init).not.toHaveBeenCalled();
    // Nor is Edge asked for the country.
    expect(fetch).not.toHaveBeenCalled();
    // Only the choice itself, for Edge.
    expect(document.cookie).toBe("aomi-analytics-consent=accepted");
  });

  it("clears what an earlier visit stored once consent is declined", async () => {
    localStorage.setItem("ph_phc_test_posthog", "{}");
    sessionStorage.setItem("ph_phc_test_window_id", "w");
    await render("declined");
    expect(localStorage.getItem("ph_phc_test_posthog")).toBeNull();
    expect(sessionStorage.getItem("ph_phc_test_window_id")).toBeNull();
  });

  it("starts one privacy-restricted client once consent is given", async () => {
    await render("accepted", "/settings");
    expect(posthog.init).toHaveBeenCalledTimes(1);
    expect(posthog.init).toHaveBeenCalledWith(
      "phc_test",
      expect.objectContaining({
        api_host: "https://us.i.posthog.com",
        autocapture: false,
        disable_session_recording: true,
        disable_surveys: true,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        person_profiles: "identified_only",
        persistence: "localStorage",
        disable_capture_url_hashes: true,
        mask_personal_data_properties: true,
        custom_personal_data_properties: expect.arrayContaining([
          "code",
          "state",
          "token",
          "return_to",
        ]),
        request_batching: false,
      }),
    );
  });

  it("identifies an account that signed in before the client loaded", async () => {
    const analytics = await import("./analytics");
    analytics.identifyAccount({ kind: "user", id: "acct_1" });
    localStorage.setItem("aomi-cookie-consent", "accepted");
    renderHook(() =>
      analytics.useProductAnalytics({
        token: "phc_test",
        app: "portal",
        excluded: never,
      }),
    );
    await flush();
    expect(posthog.identify).toHaveBeenCalledWith("acct_1");
  });

  it.each([
    ["staging.aomi.chat", "aomi-qa-123456abcdef", true],
    ["aomi.chat", "aomi-qa-123456abcdef", false],
    ["staging.aomi.chat", "ordinary", false],
  ] as const)(
    "limits automation capture to the QA visit on %s (%s)",
    async (hostname, campaign, enabled) => {
      const search = `?utm_source=aomi-qa&utm_medium=qa&utm_campaign=${campaign}`;
      vi.stubGlobal("location", new URL(`https://${hostname}/${search}`));
      try {
        await render("accepted", `/${search}`);
        expect(posthog.init.mock.calls[0]![1]).toMatchObject({
          opt_out_useragent_filter: enabled,
        });
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it("keeps the first-touch campaign through a late consent", async () => {
    window.history.replaceState(
      null,
      "",
      "/?utm_source=x&utm_campaign=launch&code=secret",
    );
    const analytics = await import("./analytics");
    // The visitor navigates in the page before accepting.
    window.history.replaceState(null, "", "/settings");
    localStorage.setItem("aomi-cookie-consent", "accepted");
    renderHook(() =>
      analytics.useProductAnalytics({
        token: "phc_test",
        app: "portal",
        excluded: never,
      }),
    );
    await flush();
    expect(posthog.register_once).toHaveBeenCalledWith({
      first_utm_source: "x",
      first_utm_campaign: "launch",
      first_touch_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    // The visit's time, from page load, not the later consent.
    const at = Date.parse(
      posthog.register_once.mock.calls[0]![0].first_touch_at,
    );
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  it("names a guest on its events without identifying it", async () => {
    const analytics = await import("./analytics");
    analytics.identifyAccount({ kind: "guest", id: "guest_1" });
    localStorage.setItem("aomi-cookie-consent", "accepted");
    renderHook(() =>
      analytics.useProductAnalytics({
        token: "phc_test",
        app: "portal",
        excluded: never,
      }),
    );
    await flush();
    expect(posthog.identify).not.toHaveBeenCalled();
    expect(posthog.register).toHaveBeenCalledWith({ guest_id: "guest_1" });
    expect(posthog.capture).toHaveBeenCalledWith("guest_linked", {
      guest_id: "guest_1",
    });
  });
});

describe("campaign forwarding", () => {
  it("reads only utm parameters", () => {
    expect(campaignOf("?utm_source=x&code=1&utm_medium=")).toEqual({
      utm_source: "x",
    });
    expect(campaignOf("?code=1")).toBeNull();
  });

  it("carries the arrival campaign onto Portal links only", async () => {
    window.history.replaceState(null, "", "/?utm_source=ads&utm_campaign=c1");
    const analytics = await import("./analytics");
    const stop = analytics.forwardCampaign(["aomi.chat"]);
    document.body.innerHTML =
      '<a id="portal" href="https://aomi.chat/?x=1">Chat</a>' +
      '<a id="tagged" href="https://aomi.chat/?utm_source=own">Chat</a>' +
      '<a id="other" href="https://example.com/">Other</a>';
    for (const id of ["portal", "tagged", "other"]) {
      const link = document.getElementById(id)!;
      link.addEventListener("click", (event) => event.preventDefault());
      link.click();
    }
    expect((document.getElementById("portal") as HTMLAnchorElement).href).toBe(
      "https://aomi.chat/?x=1&utm_source=ads&utm_campaign=c1",
    );
    expect((document.getElementById("tagged") as HTMLAnchorElement).href).toBe(
      "https://aomi.chat/?utm_source=own",
    );
    expect((document.getElementById("other") as HTMLAnchorElement).href).toBe(
      "https://example.com/",
    );
    stop();
  });
});
