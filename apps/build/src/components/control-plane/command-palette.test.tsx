import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";

const push = vi.fn();

vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  Link: (await import("@/test/navigation-link")).TestNavigationLink,
  useRouter: () => ({ navigate: ({ href }: { href: string }) => push(href) }),
  useLocation: (options: {
    select: (location: { pathname: string; searchStr: string }) => unknown;
  }) =>
    options.select({
      pathname: "/packages",
      searchStr: new URLSearchParams().toString(),
    }),
}));

import { CommandPalette, openCommandPalette } from "./command-palette";

describe("CommandPalette", () => {
  beforeEach(() => {
    push.mockClear();
    window.localStorage.clear();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    window.localStorage.clear();
  });

  it("gives focus back to what opened it", async () => {
    render(
      <>
        <button onClick={openCommandPalette}>Search</button>
        <CommandPalette />
      </>,
    );
    const opener = screen.getByRole("button", { name: "Search" });
    opener.focus();
    fireEvent.click(opener);
    await waitFor(() =>
      expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
        true,
      ),
    );

    fireEvent.keyDown(document.activeElement!, { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("opens from the header Search event", async () => {
    render(<CommandPalette />);
    expect(
      screen.queryByRole("dialog", { name: /command palette/i }),
    ).toBeNull();

    act(() => openCommandPalette());

    expect(
      await screen.findByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();
  });

  it("toggles open on ⌘K / Ctrl+K", async () => {
    render(<CommandPalette />);

    fireEvent.keyDown(window, {
      key: "k",
      code: "KeyK",
      metaKey: true,
    });

    expect(
      await screen.findByRole("dialog", { name: /command palette/i }),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, {
      key: "k",
      code: "KeyK",
      metaKey: true,
    });

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /command palette/i }),
      ).toBeNull();
    });
  });

  it("jumps to the package and agent screens", async () => {
    render(<CommandPalette />);
    act(() => openCommandPalette());
    await screen.findByRole("dialog", { name: /command palette/i });
    fireEvent.click(screen.getByRole("button", { name: /^packages\b/i }));
    expect(push).toHaveBeenCalledWith("/packages");

    act(() => openCommandPalette());
    await screen.findByRole("dialog", { name: /command palette/i });
    fireEvent.click(screen.getByRole("button", { name: /^agents\b/i }));
    expect(push).toHaveBeenCalledWith("/agents");
  });
});

it("finds both a package and an agent by slug", async () => {
  const {publisherFixture} = await import("@/features/packages/fixtures");
  render(<CommandPalette publisher={publisherFixture}/>);
  act(() => openCommandPalette());
  const field = await screen.findByLabelText("Search Build");
  fireEvent.change(field, {target: {value: "arixoneth/trade"}});
  fireEvent.keyDown(field, {key: "Enter"});
  expect(push).toHaveBeenCalledWith("/packages/trade");
  act(() => openCommandPalette());
  fireEvent.change(await screen.findByLabelText("Search Build"), {target: {value: "dottie"}});
  fireEvent.click(screen.getByRole("button", {name: /Dottie/}));
  expect(push).toHaveBeenCalledWith("/agents/dottie");
});
