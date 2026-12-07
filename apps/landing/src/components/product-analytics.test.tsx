import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
const { ProductAnalytics } = await import("./product-analytics");

const posthog = () =>
  document.head.querySelectorAll('script[src*="posthog.com"]');

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.head.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

describe("Landing product analytics", () => {
  it("renders nothing during SSR and loads nothing before consent", () => {
    expect(renderToString(<ProductAnalytics />)).toBe("");
    render(<ProductAnalytics />);
    expect(screen.getByRole("button", { name: "Accept" })).toBeVisible();
    expect(posthog()).toHaveLength(0);
  });

  it("never shows the banner or loads on a Build review page", () => {
    window.history.replaceState(null, "", "/b/bld_123#capability");
    render(<ProductAnalytics />);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    expect(posthog()).toHaveLength(0);
  });

  it("declining loads nothing; accepting loads PostHog once", () => {
    const { unmount } = render(<ProductAnalytics />);
    act(() => screen.getByRole("button", { name: "Decline" }).click());
    expect(posthog()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    unmount();
    localStorage.clear();
    render(<ProductAnalytics />);
    act(() => screen.getByRole("button", { name: "Accept" }).click());
    expect(posthog()).toHaveLength(1);
  });
});
