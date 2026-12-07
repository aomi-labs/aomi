// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  POSTHOG_SCRIPT,
  analyticsUrl,
  sanitizeCapture,
  useCookieConsent,
} from "./analytics";

const never = () => false;

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.resetModules();
  document.head.innerHTML = "";
  delete (window as { posthog?: unknown }).posthog;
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
          $current_url: "https://aomi.chat/settings?token=t#x",
          $referrer: "https://partner.example/?email=a@b.c",
          $pathname: "/settings",
          $set_once: {
            $initial_current_url: "https://aomi.chat/?return_to=%2Flink",
          },
        },
        $set: { $current_url: "https://aomi.chat/?code=1" },
      },
      never,
    );
    expect(capture?.properties).toMatchObject({
      $current_url: "https://aomi.chat/settings",
      $referrer: "https://partner.example/",
      $pathname: "/settings",
      $set_once: { $initial_current_url: "https://aomi.chat/" },
    });
    expect(capture?.$set).toEqual({ $current_url: "https://aomi.chat/" });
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

describe("loading PostHog", () => {
  async function render(consent: string | null, path = "/") {
    if (consent) localStorage.setItem("aomi-cookie-consent", consent);
    window.history.replaceState(null, "", path);
    const { useProductAnalytics } = await import("./analytics");
    return renderHook(() =>
      useProductAnalytics({
        token: "phc_test",
        app: "portal",
        excluded: (location) => location.pathname.startsWith("/link/"),
      }),
    );
  }
  const scripts = () =>
    Array.from(document.head.querySelectorAll("script")).map((s) => s.src);

  it("requests nothing before consent or after a decline", async () => {
    await render(null);
    await render("declined");
    expect(scripts()).toEqual([]);
    expect(document.cookie).toBe("");
  });

  it("clears what an earlier visit stored once consent is declined", async () => {
    localStorage.setItem("ph_phc_test_posthog", "{}");
    sessionStorage.setItem("ph_phc_test_window_id", "w");
    await render("declined");
    expect(localStorage.getItem("ph_phc_test_posthog")).toBeNull();
    expect(sessionStorage.getItem("ph_phc_test_window_id")).toBeNull();
    expect(localStorage.getItem("aomi-cookie-consent")).toBe("declined");
  });

  it("requests nothing on an excluded page, even with consent", async () => {
    await render("accepted", "/link/telegram?code=secret");
    expect(scripts()).toEqual([]);
  });

  it("queues one privacy-restricted init for the bundle once consent is given", async () => {
    await render("accepted", "/settings");
    expect(scripts()).toEqual([POSTHOG_SCRIPT]);
    const stub = (window as unknown as { posthog: { _i: unknown[][] } })
      .posthog;
    expect(stub._i).toHaveLength(1);
    const [token, config] = stub._i[0] as [string, Record<string, unknown>];
    expect(token).toBe("phc_test");
    expect(config).toMatchObject({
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
      custom_personal_data_properties: expect.arrayContaining(["code", "state", "token", "return_to"]),
    });
  });
});
