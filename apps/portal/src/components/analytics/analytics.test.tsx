import { cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
vi.mock("@aomi-labs/widget/host-composition", () => ({ Button: "button" }));
const { ProductAnalytics, excludedFromAnalytics } = await import("./analytics");

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Portal product analytics", () => {
  it("renders nothing during SSR", () => {
    expect(renderToString(<ProductAnalytics />)).toBe("");
  });

  it.each([
    "/link/telegram?code=secret",
    "/?return_to=%2Flink%2Ftelegram%3Fcode%3Dsecret",
    "/oauth/consent?client_id=x&state=y",
  ])("excludes %s from analytics", (url) => {
    window.history.replaceState(null, "", url);
    expect(excludedFromAnalytics(window.location)).toBe(true);
  });

  it("keeps ordinary pages in analytics", () => {
    window.history.replaceState(null, "", "/settings?utm_source=x");
    expect(excludedFromAnalytics(window.location)).toBe(false);
  });

});
