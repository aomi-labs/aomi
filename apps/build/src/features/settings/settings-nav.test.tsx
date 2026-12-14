import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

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

  it("lands on General and keeps planned sections collapsed", () => {
    usePathname.mockReturnValue("/settings");
    render(<SettingsNav />);
    expect(screen.getByRole("link", { name: "General" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByText("Overview")).not.toBeInTheDocument();
    const planned = screen.getByText("Planned");
    expect(planned.closest("details")).not.toHaveAttribute("open");
    fireEvent.click(planned);
    expect(planned.closest("details")).toHaveAttribute("open");
    for (const section of settingsSections) {
      expect(screen.getByRole("link", { name: section.title })).toHaveAttribute(
        "href",
        `/settings/${section.slug}`,
      );
    }
  });

  it.each([
    ["billing", "Billing", false],
    ["wallets", "Wallets", false],
    ["notifications", "Notifications", true],
  ] as const)("shows the current section at %s", (slug, title, planned) => {
    usePathname.mockReturnValue(`/settings/${slug}`);
    render(<SettingsNav />);
    expect(screen.getByRole("link", { current: "page" })).toHaveTextContent(
      title,
    );
    expect(screen.getByText("Planned").closest("details")?.open).toBe(planned);
  });
});
