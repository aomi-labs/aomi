import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
const { ProductAnalytics } = await import("./product-analytics");

afterEach(() => {
  cleanup();
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("Landing product analytics", () => {
  // Loading itself is covered by @aomi-labs/app-kit/analytics; this is the banner.
  it("renders nothing during SSR, then asks for consent", () => {
    expect(renderToString(<ProductAnalytics />)).toBe("");
    render(<ProductAnalytics />);
    expect(screen.getByRole("button", { name: "Accept" })).toBeVisible();
  });

  it("never shows the banner on a Build review page", () => {
    window.history.replaceState(null, "", "/b/bld_123#capability");
    render(<ProductAnalytics />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("hides the banner once a choice is made", () => {
    render(<ProductAnalytics />);
    act(() => screen.getByRole("button", { name: "Decline" }).click());
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(localStorage.getItem("aomi-cookie-consent")).toBe("declined");
  });

});
