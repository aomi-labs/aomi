import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

const host = vi.hoisted(() => ({
  user: undefined as { id: string } | undefined,
  mention: vi.fn(),
  addWallet: vi.fn(),
  signOut: vi.fn(async () => {}),
  frame: { name: "frame" },
}));

vi.mock("@/components/aomi-account", () => ({
  AomiAccount: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@aomi-labs/react", () => ({
  useAomiDisplayCache: () => ({ client: host.frame }),
  useAomiRuntime: () => ({ currentThreadId: "thread-1" }),
}));
vi.mock("@aomi-labs/widget/frame", () => ({
  AomiFrame: {
    Root: ({ children }: { children: ReactNode }) => (
      <div data-testid="frame">{children}</div>
    ),
    Composer: () => null,
  },
}));
vi.mock("@aomi-labs/widget/host-composition", async () => {
  const { createContext, useContext, useState } = await import("react");
  const Picker = createContext({ open: false, openPicker: () => {} });
  return {
    accountDisplayName: () => "0x1234…abcd",
    aomiButton: () => "",
    PackageNotice: () => null,
    PackageTile: () => null,
    requestCapabilityMention: host.mention,
    requestWalletPickerOpen: host.addWallet,
    signOutAndDisconnect: host.signOut,
    useAomiWalletKit: () => ({ isReady: true, accountUser: host.user }),
    useWalletPicker: () => useContext(Picker),
    WalletPicker: () =>
      useContext(Picker).open ? <div role="dialog">Sign in sheet</div> : null,
    WalletPickerProvider: ({ children }: { children: ReactNode }) => {
      const [open, setOpen] = useState(false);
      return (
        <Picker.Provider value={{ open, openPicker: () => setOpen(true) }}>
          {children}
        </Picker.Provider>
      );
    },
    WidgetScope: ({ children }: { children: ReactNode }) => children,
  };
});
vi.mock("@aomi-labs/client", () => ({
  Aomi: class {
    account = {
      packages: {
        list: async () => ({
          packages: [
            { id: "alice/lend", enabled: true },
            { id: "alice/swap", enabled: true },
          ],
        }),
      },
    };
  },
}));
vi.mock("@/features/packages/client", () => ({
  issueCode: vi.fn(),
  shortName: (id: string) => id.split("/")[1],
}));
vi.mock("@/features/packages/ui", () => ({
  AgentMark: () => null,
  Dim: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));

import { TryAgent, TryPackage } from "./try-chat";

const show = (ui: ReactNode) => {
  const client = new QueryClient();
  const wrap = (node: ReactNode) => (
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  );
  const view = render(wrap(ui));
  return (next: ReactNode) => view.rerender(wrap(next));
};

beforeEach(() => {
  host.user = undefined;
  host.mention.mockClear();
});

it("opens the sign-in sheet before the chat is there", () => {
  show(<TryAgent id="alice/saver" name="Saver" />);
  expect(screen.queryByTestId("frame")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign in to Aomi" }));
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("says who pays for the agent's turns", () => {
  const next = show(
    <TryAgent id="alice/saver" name="Saver" modelCost="builder" />,
  );
  expect(screen.getByText(/You pay for this agent/)).toBeVisible();
  next(<TryAgent id="alice/saver" name="Saver" modelCost="person" />);
  expect(screen.getByText(/your own Aomi account/)).toBeVisible();
});

it("tags the package in its own chat, in each new one and for each package", async () => {
  host.user = { id: "user-1" };
  const next = show(<TryPackage id="alice/lend" name="Lend" iconUrl={null} />);
  const tag = (id: string) => [
    { kind: "package", id, thread: "thread-1" },
    host.frame,
  ];
  await screen.findByTestId("frame");
  expect(host.mention.mock.calls).toEqual([tag("alice/lend")]);
  fireEvent.click(screen.getByRole("button", { name: "New chat" }));
  expect(host.mention).toHaveBeenCalledTimes(2);
  next(<TryPackage id="alice/swap" name="Swap" iconUrl={null} />);
  await vi.waitFor(() =>
    expect(host.mention.mock.calls.at(-1)).toEqual(tag("alice/swap")),
  );
});

it("names the account a chat runs on, adds a wallet to it and signs it out", async () => {
  host.user = { id: "user-1" };
  show(<TryAgent id="alice/helper" name="Helper" />);
  const account = screen.getByRole("button", { name: /0x1234…abcd/ });
  fireEvent.click(account);
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "Add a wallet" }),
  );
  expect(host.addWallet).toHaveBeenCalledOnce();
  fireEvent.click(account);
  host.signOut.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Sign out" }));
  expect(await screen.findByText("Sign out failed. Try again.")).toBeVisible();
});
