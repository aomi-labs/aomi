import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const usePathname = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: (await import("@/test/navigation-link")).TestNavigationLink,
  useLocation: (options: {
    select: (location: { pathname: string; searchStr: string }) => unknown;
  }) =>
    options.select({
      pathname: usePathname(),
      searchStr: new URLSearchParams().toString(),
    }),
}));

import { SettingsNav } from "./settings-nav";
import { settingsSections } from "./settings-data";

describe("SettingsNav", () => {
  beforeEach(() => {
    usePathname.mockReset();
  });

  it("lands on General and links every section", () => {
    usePathname.mockReturnValue("/settings");
    render(<SettingsNav />);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(
      "General",
    );
    for (const { slug, title } of settingsSections) {
      expect(screen.getByRole("link", { name: title })).toHaveAttribute(
        "href",
        `/settings/${slug}`,
      );
    }
  });

  it.each([
    ["billing", "Billing"],
    ["wallets", "Wallets"],
  ])("shows the current section at %s", (slug, title) => {
    usePathname.mockReturnValue(`/settings/${slug}`);
    render(<SettingsNav />);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(
      title,
    );
  });
});
