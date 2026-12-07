import { cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
vi.mock("@aomi-labs/widget/host-composition", () => ({ Button: "button" }));
const { ProductAnalytics, excludedFromAnalytics } = await import("./analytics");

const posthog = () =>
  document.head.querySelectorAll('script[src*="posthog.com"]');

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Portal product analytics", () => {
  it("renders nothing during SSR", () => {
    expect(renderToString(<ProductAnalytics />)).toBe("");
  });

  it("loads nothing before consent", () => {
    window.history.replaceState(null, "", "/settings");
    render(<ProductAnalytics />);
    expect(posthog()).toHaveLength(0);
  });

  it.each([
    "/link/telegram?code=secret",
    "/?return_to=%2Flink%2Ftelegram%3Fcode%3Dsecret",
    "/oauth/consent?client_id=x&state=y",
  ])("never loads on %s, even with consent", (url) => {
    localStorage.setItem("aomi-cookie-consent", "accepted");
    window.history.replaceState(null, "", url);
    expect(excludedFromAnalytics(window.location)).toBe(true);
    render(<ProductAnalytics />);
    expect(posthog()).toHaveLength(0);
  });

  it("loads on ordinary pages with consent", () => {
    localStorage.setItem("aomi-cookie-consent", "accepted");
    window.history.replaceState(null, "", "/settings");
    render(<ProductAnalytics />);
    expect(posthog()).toHaveLength(1);
  });
});
