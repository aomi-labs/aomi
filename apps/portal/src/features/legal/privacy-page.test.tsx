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
});

it("lets a visitor who accepted turn analytics off, and names the real provider", () => {
  localStorage.setItem("aomi-cookie-consent", "accepted");
  const { container } = render(<PrivacyPolicy />);
  fireEvent.click(screen.getByRole("button", { name: "Turn off analytics" }));
  expect(localStorage.getItem("aomi-cookie-consent")).toBe("declined");
  expect(screen.getByRole("status").textContent).toContain("off");
  expect(container.textContent).not.toContain("Whether or not you accept");
  expect(container.textContent).not.toContain("Google Analytics");
  // No server reports a transaction.
  expect(container.textContent).toMatch(/never includes your\s+transactions/);
});
