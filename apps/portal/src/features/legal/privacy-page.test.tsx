// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
}));

const { PrivacyPolicy } = await import("./privacy-page");

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.cookie = "aomi-analytics-consent=; Path=/; Max-Age=0";
});

it("lets a visitor who accepted turn analytics off, and names the real provider", () => {
  localStorage.setItem("aomi-cookie-consent", "accepted");
  const { container, unmount } = render(<PrivacyPolicy />);
  expect(document.cookie).toContain("aomi-analytics-consent=accepted");
  fireEvent.click(screen.getByRole("button", { name: "Turn off analytics" }));
  expect(localStorage.getItem("aomi-cookie-consent")).toBe("declined");
  expect(screen.getByRole("status").textContent).toContain("Analytics preference: off");
  expect(document.cookie).not.toContain("aomi-analytics-consent=accepted");
  expect(container.textContent).not.toContain("Whether or not you accept");
  expect(container.textContent).not.toContain("Google Analytics");
  expect(container.textContent).toMatch(/If you accept: the country you connect from/);
  expect(container.textContent).toMatch(/event\s+properties, and we instruct PostHog to disable/);
  // No server reports a transaction.
  expect(container.textContent).toMatch(/never includes your\s+transactions/);
  expect(container.textContent).toMatch(/It holds no\s+identifier and lasts up to 400 days/);

  unmount();
  render(<PrivacyPolicy />);
  expect(screen.getByRole("status").textContent).toContain("Analytics preference: off");
  fireEvent.click(screen.getByRole("button", { name: "Turn on analytics" }));
  expect(localStorage.getItem("aomi-cookie-consent")).toBe("accepted");
  expect(screen.getByRole("status").textContent).toContain("Analytics preference: on");
  expect(document.cookie).toContain("aomi-analytics-consent=accepted");
});
