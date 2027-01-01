import { afterEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { useEffect, useState, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ExtUserProvider } from "@aomi-labs/react";
import type { AomiWalletKit } from "@/wallet/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { AccountGraphApiError } from "@aomi-labs/client";
import {
  AOMI_BOOTING_WALLET_KIT,
  AomiWalletKitContextProvider,
} from "@/wallet/context";
import {
  WalletPickerProvider,
  WalletSignInOptionsContext,
  useWalletPicker,
} from "./wallet-picker-context";
import { WalletPicker } from "./wallet-picker";
import {
  createSheetChannel,
  SheetChannelContext,
} from "@/wallet/picker/picker-context";

afterEach(cleanup);

const MAIN = "0xda65000000000000000000000000000000003cf0";
const NEW = "0x77c100000000000000000000000000000000a20e";

function rabbyRow(address: string, overrides: Partial<WalletRow> = {}) {
  return {
    key: `evm:${address}`,
    family: "evm",
    address,
    kind: "external",
    walletName: "Rabby",
    brand: "Rabby",
    connectionId: `rabby-uid#${address}`,
    state: "guest",
    connected: true,
    linked: false,
    operating: false,
    active: false,
    pendingStep: null,
    actions: [],
    ...overrides,
  } as WalletRow;
}

function baseKit(overrides: Partial<AomiWalletKit> = {}): AomiWalletKit {
  return {
    ...AOMI_BOOTING_WALLET_KIT,
    isReady: true,
    canConnect: true,
    evmWallets: [
      {
        id: "rabby-uid",
        label: "Rabby",
        family: "evm",
        kind: "evm",
        status: "available",
      },
      {
        id: "phantom-uid",
        label: "Phantom",
        family: "evm",
        kind: "evm",
        status: "available",
      },
      {
        id: "walletConnect",
        label: "WalletConnect",
        family: "evm",
        kind: "walletconnect",
        status: "qr",
      },
    ],
    solanaWallets: [{ name: "Phantom", installed: true, ready: true }],
    ...overrides,
  };
}

let setKit: (update: (kit: AomiWalletKit) => AomiWalletKit) => void;
const connectPrivy = vi.fn(async () => undefined);
const channel = createSheetChannel();

function Open() {
  const { openPicker } = useWalletPicker();
  useEffect(() => {
    openPicker();
  }, [openPicker]);
  return null;
}

function Harness({
  initial,
  open = true,
  thread = "chat",
  children,
}: {
  initial: AomiWalletKit;
  open?: boolean;
  thread?: string;
  children?: ReactNode;
}) {
  const [kit, update] = useState(initial);
  setKit = update;
  return (
    <ExtUserProvider>
      <AomiWalletKitContextProvider value={kit}>
        <WalletSignInOptionsContext.Provider
          value={[
            {
              id: "privy",
              label: "Privy",
              description: "Email, Google, X or Apple",
              family: "multichain",
              kind: "social",
              status: "available",
              connect: connectPrivy,
            },
          ]}
        >
          <SheetChannelContext.Provider value={channel}>
            <WalletPickerProvider thread={thread}>
              {open ? <Open /> : null}
              <WalletPicker />
              {children}
            </WalletPickerProvider>
          </SheetChannelContext.Provider>
        </WalletSignInOptionsContext.Provider>
      </AomiWalletKitContextProvider>
    </ExtUserProvider>
  );
}

describe("wallet sheet", () => {
  it("lists every way in at once, each network's wallets together", () => {
    render(<Harness initial={baseKit()} />);
    expect(screen.getByText("Sign in to Aomi")).toBeInTheDocument();
    const rows = (group: string) =>
      within(screen.getByRole("region", { name: group }))
        .getAllByRole("button")
        .map((row) => row.textContent);
    expect(
      screen.getByRole("button", { name: /Privy/ }).closest("section"),
    ).toBeNull();
    expect(rows("EVM networks")).toEqual([
      "RabbyInstalled",
      "PhantomInstalled",
      "WalletConnectScan with a phone wallet",
    ]);
    expect(rows("Solana")).toEqual(["PhantomInstalled"]);
  });

  it.each([
    ["EVM networks", "connectEvmWallet"],
    ["Solana", "connectSolanaWallet"],
  ] as const)(
    "connects Phantom on %s straight from its list",
    (group, call) => {
      const connect = {
        connectEvmWallet: vi.fn(async () => {}),
        connectSolanaWallet: vi.fn(async () => {}),
      };
      render(<Harness initial={baseKit(connect)} />);
      fireEvent.click(
        within(screen.getByRole("region", { name: group })).getByText(
          "Phantom",
        ),
      );
      expect(screen.getByText("Check Phantom")).toBeInTheDocument();
      for (const [name, spy] of Object.entries(connect))
        expect(spy).toHaveBeenCalledTimes(name === call ? 1 : 0);
    },
  );

  // Pin the external journey selectors even when both wallets show the same copy.
  it.each([
    ["aomi-sign-in-choice-evm-metamask", "connectEvmWallet", "metamask-uid"],
    ["aomi-sign-in-choice-svm-phantom", "connectSolanaWallet", "Phantom"],
  ] as const)("routes %s by provider and family", (id, method, wallet) => {
    const kit = baseKit({
      connectEvmWallet: vi.fn(),
      connectSolanaWallet: vi.fn(),
    });
    kit.evmWallets = ["metamask-uid", "phantom-uid"].map((id) => ({
      id,
      label: "Connect wallet",
      family: "evm",
      kind: "evm",
      status: "available",
    }));
    render(<Harness initial={kit} />);
    fireEvent.click(screen.getByTestId(id));
    expect(kit[method]).toHaveBeenCalledWith(wallet);
  });

  it("has no Solana list without a Solana wallet", () => {
    render(<Harness initial={baseKit({ solanaWallets: [] })} />);
    expect(screen.getByRole("region", { name: "EVM networks" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Solana" })).toBeNull();
  });

  it("adds a New agent wallet row on top when adding, which names and creates one", async () => {
    const created: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        created.push(JSON.parse(String(init?.body)));
        return Response.json({
          id: "g-1",
          name: "Trading",
          created_at: 1,
          addresses: [],
          connections: [],
        });
      }),
    );
    render(<Harness initial={baseKit({ accountUser: { id: "acct-1" } })} />);
    fireEvent.click(screen.getByRole("button", { name: /New agent wallet/ }));
    // The step loads on demand.
    const name = await screen.findByRole(
      "textbox",
      { name: "Name" },
      { timeout: 5000 },
    );
    expect(name).toHaveValue("Agent wallet");
    fireEvent.change(name, { target: { value: " Trading " } });
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Create wallet" })),
    );
    expect(created).toEqual([
      { id: expect.any(String), name: "Trading", families: ["evm", "svm"] },
    ]);
    await waitFor(() =>
      expect(screen.queryByText("New agent wallet")).toBeNull(),
    );
    vi.unstubAllGlobals();
  });

  it("lists only the wallets of the family one is added for, also after going back", async () => {
    render(
      <Harness
        initial={baseKit({
          accountUser: { id: "acct-1" },
          connectSolanaWallet: () => new Promise<void>(() => {}),
        })}
        open={false}
      />,
    );
    act(() => channel.request({ kind: "add", family: "svm" }));
    const only = () => {
      const solana = screen.getByRole("region", { name: "Solana" });
      expect(within(solana).getAllByRole("button")).toHaveLength(1);
      expect(screen.queryByRole("region", { name: "EVM networks" })).toBeNull();
      expect(screen.queryByText("New agent wallet")).toBeNull();
      expect(screen.queryByText("Privy")).toBeNull();
      return within(solana).getByRole("button", { name: /Phantom/ });
    };
    fireEvent.click(only());
    fireEvent.click(
      await screen.findByRole("button", { name: "Use another wallet" }),
    );
    only();
  });

  it("tells who asked for a wallet only about the one added there", async () => {
    const onAdded = vi.fn();
    const linkWallet = vi.fn(async () => undefined);
    const connectEvmWallet = vi.fn(async () =>
      setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] })),
    );
    render(
      <Harness
        initial={baseKit({
          accountUser: { id: "acct-1" },
          linkWallet,
          connectEvmWallet,
        })}
        open={false}
      />,
    );
    const add = (tell?: typeof onAdded) =>
      act(() => channel.request({ kind: "add", family: "evm", onAdded: tell }));
    const rabby = async () =>
      fireEvent.click(await screen.findByRole("button", { name: /Rabby/ }));
    // Closed without one, then a wallet is added for something else.
    add(onAdded);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    add();
    await rabby();
    await waitFor(() => expect(linkWallet).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onAdded).not.toHaveBeenCalled();
    add(onAdded);
    await rabby();
    await waitFor(() =>
      expect(onAdded).toHaveBeenCalledWith({ family: "evm", address: MAIN }),
    );
    expect(onAdded).toHaveBeenCalledOnce();
  });

  it("says when this browser has no wallet of that family", () => {
    render(
      <Harness
        initial={baseKit({
          accountUser: { id: "acct-1" },
          solanaWallets: [],
        })}
        open={false}
      />,
    );
    act(() => channel.request({ kind: "add", family: "svm" }));
    screen.getByText("No Solana wallet found in this browser.");
  });

  it("never offers an agent wallet when signing in", () => {
    render(<Harness initial={baseKit()} />);
    expect(screen.queryByText("New agent wallet")).toBeNull();
  });

  it.each([
    "success",
    "wrong purpose",
    "different account",
    "another guest",
    "changed thread",
    "changed wallet",
    "expired",
    "cancelled",
  ])(
    "consumes a check at most once after this sheet authenticates its wallet (%s)",
    async (result) => {
      let picker!: ReturnType<typeof useWalletPicker>;
      function Opener() {
        picker = useWalletPicker();
        return null;
      }
      const initial = baseKit({
        accountStatus: "ready",
        accountGuest: true,
        accountGuestUserId: "guest",
        connectEvmWallet: async () =>
          setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] })),
        linkWallet: async () =>
          setKit((kit) => ({
            ...kit,
            accountGuest: false,
            accountUser: { id: "owner" },
            accountWallets: [
              {
                id: "id",
                family: "evm",
                address: result === "changed wallet" ? NEW : MAIN,
                linkedVia: "siwe",
              },
            ],
          })),
      });
      const view = (thread: string) => (
        <Harness open={false} initial={initial} thread={thread}>
          <Opener />
        </Harness>
      );
      const { rerender } = render(view("chat"));
      act(() => picker.openPicker({ continueKey: "chat/turn/positions" }));
      if (result === "changed thread") {
        rerender(view("other"));
        rerender(view("chat"));
      }
      if (result === "another guest")
        act(() => setKit((kit) => ({ ...kit, accountGuestUserId: "another" })));
      if (result === "cancelled") {
        act(() => picker.closePicker());
        act(() => picker.openPicker());
      }
      fireEvent.click(screen.getByText("Rabby"));
      await waitFor(() => expect(picker.open).toBe(false), { timeout: 5000 });
      const clock = vi.spyOn(Date, "now");
      if (result === "expired") clock.mockReturnValue(Date.now() + 300001);
      expect(
        picker.takeLogin?.(
          result === "wrong purpose"
            ? "chat/turn/loans"
            : "chat/turn/positions",
          result === "different account" ? "other" : "owner",
        ) ?? false,
      ).toBe(result === "success");
      clock.mockRestore();
      expect(picker.takeLogin?.("chat/turn/positions", "owner") ?? false).toBe(
        false,
      );
    },
  );

  it("shows the opener's purpose under the header until the sheet closes", () => {
    let open!: ReturnType<typeof useWalletPicker>["openPicker"];
    function Opener() {
      open = useWalletPicker().openPicker;
      return null;
    }
    render(
      <Harness initial={baseKit()} open={false}>
        <Opener />
      </Harness>,
    );
    act(() =>
      open({
        purpose: {
          icon: <svg data-testid="mark" />,
          text: "To connect Claude to your account",
        },
      }),
    );
    const purpose = screen.getByText("To connect Claude to your account");
    expect(purpose).toHaveAttribute("data-sheet-purpose");
    expect(screen.getByTestId("mark")).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    act(() => open());
    expect(screen.getByText("Sign in to Aomi")).toBeInTheDocument();
    expect(document.querySelector("[data-sheet-purpose]")).toBeNull();
  });

  it("connects, asks for the signature at once, and falls back to Verify", async () => {
    const linkWallet = vi
      .fn()
      .mockRejectedValueOnce(new Error("User rejected the request."))
      .mockResolvedValueOnce(undefined);
    const connectEvmWallet = vi.fn(async () => {
      setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] }));
    });
    render(<Harness initial={baseKit({ linkWallet, connectEvmWallet })} />);

    fireEvent.click(screen.getByText("Rabby"));
    await waitFor(() =>
      expect(linkWallet).toHaveBeenCalledWith(
        expect.objectContaining({
          family: "evm",
          address: MAIN,
          accountId: `rabby-uid#${MAIN}`,
        }),
      ),
    );
    expect(connectEvmWallet).toHaveBeenCalledWith("rabby-uid");
    const sign = await screen.findByRole("button", { name: "Sign message" });
    expect(screen.getByText("Check Rabby")).toBeInTheDocument();

    fireEvent.click(sign);
    await waitFor(() => expect(linkWallet).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText("Check Rabby")).not.toBeInTheDocument(),
    );
  });

  it("ends a pending sign-in when the user picks another wallet", async () => {
    const linkWallet = vi.fn(() => new Promise<void>(() => undefined));
    const connectEvmWallet = vi.fn(async () => {
      setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] }));
    });
    render(<Harness initial={baseKit({ linkWallet, connectEvmWallet })} />);

    fireEvent.click(screen.getByText("Rabby"));
    await waitFor(() => expect(linkWallet).toHaveBeenCalledOnce());
    const { live } = (
      linkWallet.mock.calls[0] as unknown as [{ live: () => boolean }]
    )[0];
    expect(live()).toBe(true);

    fireEvent.click(await screen.findByText("Use another wallet"));
    expect(live()).toBe(false);
  });

  it("ends a pending sign-in when the sheet unmounts", async () => {
    const linkWallet = vi.fn(() => new Promise<void>(() => undefined));
    const connectEvmWallet = vi.fn(async () => {
      setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] }));
    });
    const { unmount } = render(
      <Harness initial={baseKit({ linkWallet, connectEvmWallet })} />,
    );

    fireEvent.click(screen.getByText("Rabby"));
    await waitFor(() => expect(linkWallet).toHaveBeenCalledOnce());
    const { live } = (
      linkWallet.mock.calls[0] as unknown as [{ live: () => boolean }]
    )[0];
    expect(live()).toBe(true);

    unmount();
    expect(live()).toBe(false);
  });

  it("makes an address already in the account active without a signature", async () => {
    const linkWallet = vi.fn();
    const selectAccount = vi.fn(async () => undefined);
    const connectEvmWallet = vi.fn(async () => {
      setKit((kit) => ({
        ...kit,
        wallets: [rabbyRow(MAIN, { state: "ready", linked: true })],
      }));
    });
    render(
      <Harness
        initial={baseKit({
          accountUser: { id: "acct-1" },
          linkWallet,
          selectAccount,
          connectEvmWallet,
        })}
      />,
    );
    expect(screen.getByText("Add a wallet")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Rabby"));
    await waitFor(() =>
      expect(selectAccount).toHaveBeenCalledWith(`rabby-uid#${MAIN}`),
    );
    await waitFor(() =>
      expect(screen.queryByText("Add a wallet")).not.toBeInTheDocument(),
    );
    expect(linkWallet).not.toHaveBeenCalled();
  });

  it("allows retry after linked wallet selection fails without relinking", async () => {
    const linkWallet = vi.fn();
    const selectAccount = vi.fn().mockRejectedValueOnce(new Error("offline"));
    render(
      <Harness
        initial={baseKit({
          accountUser: { id: "acct-1" },
          wallets: [rabbyRow(MAIN, { state: "ready", linked: true })],
          selectAccount,
          linkWallet,
        })}
      />,
    );
    fireEvent.click(screen.getByText("Rabby"));
    await screen.findByText("Couldn’t select Rabby. Try again.");
    fireEvent.click(screen.getByText("Rabby"));
    await waitFor(() =>
      expect(screen.queryByText("Add a wallet")).not.toBeInTheDocument(),
    );
    expect(selectAccount).toHaveBeenCalledTimes(2);
    expect(linkWallet).not.toHaveBeenCalled();
  });

  it("reconnects an embedded address through its own provider", () => {
    const connectSocial = vi.fn(async () => undefined);
    const key = `evm:${MAIN}`;
    render(
      <Harness
        open={false}
        initial={baseKit({
          identity: {
            ...AOMI_BOOTING_WALLET_KIT.identity,
            embeddedProvider: "privy",
          },
          connectSocial,
          wallets: [
            rabbyRow(MAIN, {
              kind: "embedded",
              provider: "privy",
              state: "offline",
              reason: "disconnected",
              linked: true,
              linkedWalletId: "w1",
            } as Partial<WalletRow>),
          ],
        })}
      />,
    );
    act(() => channel.request({ kind: "connect", key }));
    expect(connectPrivy).toHaveBeenCalledOnce();
    expect(connectSocial).not.toHaveBeenCalled();
  });

  it.each([
    ["cookie", "merge"],
    ["cookie", "switch"],
    ["widget", "merge"],
  ] as const)(
    "offers a merge in a %s session and handles %s with supported actions",
    async (session, action) => {
      const linkWallet = vi.fn().mockRejectedValue(
        new AccountGraphApiError(
          409,
          {
            error: "account_merge_available",
            ticket: "t1",
            other: {
              name: "0xDA65…3CF0",
              created_at: "2026-09-12T00:00:00Z",
              chats: 12,
              wallets: 2,
              credits: "0",
              dropped: [
                "OpenAI model key (you already have one here)",
                "Search app · token (re-enter it after merging)",
              ],
            },
          },
          "",
        ),
      );
      const mergeAccount = vi.fn(async () => ({ chats: 12 }));
      const switchToMergeSource = session === "cookie" ? vi.fn() : undefined;
      const connectEvmWallet = vi.fn(async () => {
        setKit((kit) => ({ ...kit, wallets: [rabbyRow(MAIN)] }));
      });
      render(
        <Harness
          initial={baseKit({
            accountUser: { id: "acct-1" },
            linkWallet,
            mergeAccount,
            switchToMergeSource,
            connectEvmWallet,
          })}
        />,
      );
      fireEvent.click(screen.getByText("Rabby"));
      expect(await screen.findByText("Merge accounts")).toBeInTheDocument();
      expect(
        screen.getByText("Saved keys from the other account won’t carry over:"),
      ).toBeInTheDocument();
      expect(
        screen.getAllByRole("listitem").map((item) => item.textContent),
      ).toEqual([
        "OpenAI model key (you already have one here)",
        "Search app · token (re-enter it after merging)",
      ]);
      // All three tiles show, even with no credits.
      expect(screen.getByText("chats")).toBeInTheDocument();
      expect(screen.getByText("wallets")).toBeInTheDocument();
      expect(screen.getByText("credits")).toBeInTheDocument();
      const switchButton = screen.queryByRole("button", {
        name: "Switch to that account instead",
      });
      if (session === "cookie") expect(switchButton).toBeInTheDocument();
      else expect(switchButton).not.toBeInTheDocument();

      if (action === "switch") {
        fireEvent.click(switchButton!);
        await waitFor(() =>
          expect(switchToMergeSource).toHaveBeenCalledWith("t1"),
        );
        expect(mergeAccount).not.toHaveBeenCalled();
      } else {
        fireEvent.click(
          screen.getByRole("button", { name: "Merge into this account" }),
        );
        await waitFor(() => expect(mergeAccount).toHaveBeenCalledWith("t1"));
      }
      await waitFor(() =>
        expect(screen.queryByText("Merge accounts")).not.toBeInTheDocument(),
      );
    },
  );

  it.each([
    [
      "account_merge_payment_in_progress",
      "Your last reply is still being billed — try again in a moment.",
    ],
    [
      "account_merge_commits_in_flight",
      "The other account has a trade in progress. Try again in a minute.",
    ],
    [
      "account_merge_in_progress",
      "One of these accounts is being connected right now. Try again in a minute.",
    ],
  ])("explains why a merge remains blocked: %s", async (code, copy) => {
    const mergeAccount = vi
      .fn()
      .mockRejectedValue(new AccountGraphApiError(409, { error: code }, ""));
    render(
      <Harness
        open={false}
        initial={baseKit({ accountUser: { id: "acct-1" }, mergeAccount })}
      />,
    );
    act(() =>
      setKit((kit) => ({
        ...kit,
        accountConflict: {
          code: "already_linked_to_another_account",
          signalType: null,
          provider: "privy",
          mergeOffer: {
            ticket: "billing-ticket",
            other: {
              name: "Other account",
              created_at: "2026-09-12T00:00:00Z",
              chats: 1,
              wallets: 1,
              credits: "0",
              dropped: [],
            },
          },
        },
      })),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Merge into this account" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(copy);
    expect(
      screen.getByRole("button", { name: "Merge into this account" }),
    ).toBeEnabled();
  });

  it("offers a merge when an added Privy login opens another account", async () => {
    const mergeAccount = vi.fn(async () => ({ chats: 3 }));
    render(
      <Harness
        open={false}
        initial={baseKit({ accountUser: { id: "acct-1" }, mergeAccount })}
      />,
    );
    act(() =>
      setKit((kit) => ({
        ...kit,
        accountConflict: {
          code: "already_linked_to_another_account",
          signalType: null,
          provider: "privy",
          mergeOffer: {
            ticket: "t2",
            other: {
              name: "privy user",
              created_at: "2026-09-12T00:00:00Z",
              chats: 3,
              wallets: 2,
              credits: "0",
              dropped: [],
            },
          },
        },
      })),
    );
    expect(await screen.findByText("Merge accounts")).toBeInTheDocument();
    expect(
      screen.getByText("Privy already signs in to another Aomi account."),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/These saved keys won’t carry over/),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Merge into this account" }),
    );
    await waitFor(() => expect(mergeAccount).toHaveBeenCalledWith("t2"));
  });
});

describe("wallet app switching accounts", () => {
  const signedIn = (wallets: WalletRow[], extra: Partial<AomiWalletKit> = {}) =>
    baseKit({ accountUser: { id: "acct-1" }, wallets, ...extra });

  it("makes a linked address active without opening the sheet", async () => {
    const activateWallet = vi.fn(async () => "active" as const);
    render(
      <Harness
        open={false}
        initial={signedIn(
          [rabbyRow(MAIN, { state: "ready", linked: true, operating: true })],
          { activateWallet },
        )}
      />,
    );
    act(() =>
      setKit((kit) => ({
        ...kit,
        wallets: [rabbyRow(NEW, { state: "ready", linked: true })],
      })),
    );
    await waitFor(() =>
      expect(activateWallet).toHaveBeenCalledWith(`evm:${NEW}`),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens the new-address sheet for an unlinked address", async () => {
    const linkWallet = vi.fn(async () => undefined);
    render(
      <Harness
        open={false}
        initial={signedIn(
          [rabbyRow(MAIN, { state: "ready", linked: true, operating: true })],
          { linkWallet },
        )}
      />,
    );
    act(() =>
      setKit((kit) => ({
        ...kit,
        wallets: [rabbyRow(NEW, { state: "unlinked" })],
      })),
    );
    expect(await screen.findByText("New address in Rabby")).toBeInTheDocument();
    expect(
      screen.getByText(/Until you verify, Aomi keeps using 0xDA65…3CF0/),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Verify and add to account" }),
    );
    await waitFor(() =>
      expect(linkWallet).toHaveBeenCalledWith(
        expect.objectContaining({ address: NEW }),
      ),
    );
  });

  it("asks nothing when the wallet switches accounts while signed out", () => {
    const activateWallet = vi.fn(async () => "active" as const);
    const ready = { state: "ready", linked: true } as Partial<WalletRow>;
    render(
      <Harness
        open={false}
        initial={baseKit({ wallets: [rabbyRow(MAIN, ready)], activateWallet })}
      />,
    );
    act(() => setKit((kit) => ({ ...kit, wallets: [rabbyRow(NEW, ready)] })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(activateWallet).not.toHaveBeenCalled();
  });

  it("does not pop the new-address sheet again after Not now", async () => {
    const main = rabbyRow(MAIN, { state: "ready", linked: true });
    const added = rabbyRow(NEW, { state: "unlinked" });
    render(<Harness open={false} initial={signedIn([main])} />);
    act(() => setKit((kit) => ({ ...kit, wallets: [added] })));
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    act(() => setKit((kit) => ({ ...kit, wallets: [main] })));
    act(() => setKit((kit) => ({ ...kit, wallets: [added] })));
    expect(screen.queryByText("New address in Rabby")).not.toBeInTheDocument();
  });

  it("does not open anything when a wallet reconnects on page load", () => {
    render(<Harness open={false} initial={signedIn([])} />);
    act(() =>
      setKit((kit) => ({
        ...kit,
        wallets: [rabbyRow(NEW, { state: "unlinked" })],
      })),
    );
    expect(screen.queryByText("New address in Rabby")).not.toBeInTheDocument();
  });
});
