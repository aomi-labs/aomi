import { renderToStaticMarkup } from "react-dom/server";
import { AccountAvatar } from "../account-avatar";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { AccountManagement } from "./account-management";

const disconnect = [{ kind: "disconnect", connectionId: "c" }] as const;

const row = (address: string, overrides: Partial<WalletRow> = {}): WalletRow =>
  ({
    key: `evm:${address.toLowerCase()}`,
    family: "evm",
    address,
    kind: "external",
    state: "ready",
    linkedWalletId: `linked:${address}`,
    linked: true,
    connected: true,
    operating: false,
    active: false,
    brand: "Rabby",
    pendingStep: null,
    actions: [...disconnect],
    ...overrides,
  }) as WalletRow;

const main = row("0xda65d415cc9d5ddc2a08bdffc996750755fc3cf0", {
  label: "Main",
  active: true,
});
const trading = row("0x12a4000000000000000000000000000000009b3f", {
  label: "Trading",
  connected: false,
  pendingStep: "switch",
  actions: [],
});
const metamask = row("0x4f02000000000000000000000000000000077de0", {
  brand: "MetaMask",
  connected: false,
  pendingStep: "connect",
  actions: [],
});
const privyEvm = row("0x13af000000000000000000000000000000005cf7", {
  kind: "embedded",
  provider: "privy",
  brand: "Privy",
  actions: [],
});
const privySvm = row("Dmf3fB111111111111111111111111111111djxu", {
  key: "svm:Dmf3fB111111111111111111111111111111djxu",
  family: "svm",
  kind: "embedded",
  provider: "privy",
  brand: "Privy",
  active: true,
  actions: [],
});
const privy = {
  id: "privy-1",
  provider: "privy",
  subject: "privy-user",
  email: "aron@megyeri.eu",
};

const renderSettings = (
  rows: WalletRow[],
  extra: Partial<Parameters<typeof AccountManagement>[0]> = {},
) =>
  render(
    <AccountManagement
      user={{ id: "user-1", displayName: "Aron" }}
      rows={rows}
      signInMethods={[privy]}
      pending={null}
      onActivate={vi.fn()}
      onAddWallet={vi.fn()}
      {...extra}
    />,
  );

const address = (item: WalletRow) =>
  document.querySelector(`[data-wallet-row="${item.key}"]`) as HTMLElement;
/** The wallet the address belongs to. */
const rowFor = (item: WalletRow) =>
  address(item).closest("[data-wallet]") as HTMLElement;

/** Opens a wallet's Manage sheet by clicking its row. */
const manage = async (item: WalletRow) => {
  fireEvent.click(rowFor(item));
  return screen.findByRole("dialog");
};
const click = (sheet: HTMLElement, name: string) =>
  fireEvent.click(within(sheet).getByRole("button", { name }));
/** The sheet's own actions, in order. */
const actionsOf = (sheet: HTMLElement) =>
  within(sheet)
    .getAllByRole("button")
    .map((button) => button.textContent)
    .filter((text) =>
      /^(Connect |Switch |Sign |Rename|Remove)/.test(text ?? ""),
    );

describe("Wallets & access", () => {
  it("uses the canonical account avatar in Profile while preserving wallet brands", () => {
    const { container } = renderSettings([main]);
    const expected = document.createElement("div");
    expected.innerHTML = renderToStaticMarkup(
      <AccountAvatar seed="user-1" size={36} />,
    );
    const avatar = expected.firstElementChild as SVGSVGElement;
    // Serialize its corner style the way the DOM writes it.
    avatar.style.cssText = avatar.style.cssText;
    expect(container.querySelector("[data-account-avatar]")?.outerHTML).toBe(
      avatar.outerHTML,
    );
    expect(rowFor(main).querySelector("[data-account-avatar]")).toBeNull();
    expect(
      rowFor(main).querySelector('[data-wallet-brand="rabby"]'),
    ).not.toBeNull();
  });

  it("spins on a first login's row until its wallets are made", () => {
    const spinners = () => screen.queryAllByRole("status");
    const { unmount } = renderSettings([], { loginSubject: "privy-user" });
    expect(spinners()).toHaveLength(2);
    unmount();
    // Signed in somewhere else: nothing is on its way here.
    renderSettings([], { loginSubject: undefined });
    expect(spinners()).toHaveLength(0);
  });

  it("marks no address in use when the chosen one cannot sign here", () => {
    const signedOut = row("0x13af000000000000000000000000000000005cf7", {
      kind: "embedded",
      provider: "privy",
      brand: "Privy",
      connected: false,
      chosen: true,
      pendingStep: "connect",
      actions: [],
    });
    renderSettings([signedOut]);
    expect(address(signedOut).dataset.active).toBeUndefined();
    expect(rowFor(signedOut)).not.toHaveAccessibleName(/in use/);
    expect(within(rowFor(signedOut)).getByText("Signed out")).toBeTruthy();
    // The strip offers the step it needs.
    expect(
      screen.getByRole("button", { name: "Sign in with Privy (EVM Privy)" }),
    ).toHaveTextContent("Sign in");
  });

  it("shows the login's email, never a placeholder, on Privy", () => {
    const withEmail = { ...privyEvm, loginEmail: "aron@megyeri.eu" };
    const { unmount } = renderSettings([withEmail]);
    expect(
      rowFor(withEmail).querySelectorAll("[data-wallet-row]"),
    ).toHaveLength(1);
    expect(within(rowFor(withEmail)).getByText("Privy")).toBeInTheDocument();
    expect(rowFor(withEmail)).toHaveTextContent("aron@megyeri.eu");
    unmount();

    renderSettings([privyEvm, privySvm], {
      signInMethods: [
        { ...privy, email: undefined, displayLabel: "privy user" },
      ],
    });
    expect(screen.queryByText(/privy user/)).not.toBeInTheDocument();
    // Both addresses sit side by side in the one row.
    expect(rowFor(privyEvm)).toBe(rowFor(privySvm));
  });

  it("lists every wallet you sign with under one Sign-in wallets band", () => {
    renderSettings([main, trading, metamask, privyEvm, privySvm]);
    expect(screen.getAllByText("Sign-in wallets")).toHaveLength(1);
    // Three apps and one login.
    expect(document.querySelectorAll("[data-wallet]")).toHaveLength(4);
  });

  it("titles a row with its name, and names the app only of a renamed one", () => {
    renderSettings([main, metamask]);
    expect(within(rowFor(main)).getByText("Main")).toBeInTheDocument();
    expect(within(rowFor(main)).getByText("Rabby")).toBeInTheDocument();
    expect(
      rowFor(main).querySelector('[data-wallet-brand="rabby"]'),
    ).not.toBeNull();
    expect(within(rowFor(metamask)).getAllByText("MetaMask")).toHaveLength(1);
  });

  it("puts a dot before every address and marks only the one in use", () => {
    renderSettings([main, trading, metamask, privyEvm, privySvm]);
    for (const item of [main, trading, metamask, privyEvm, privySvm])
      expect(address(item).querySelector(".rounded-full")).not.toBeNull();
    expect(
      [main, trading, metamask, privyEvm, privySvm].filter(
        (item) => address(item).dataset.active,
      ),
    ).toEqual([main, privySvm]);
    expect(rowFor(main)).toHaveAccessibleName(/in use$/);
  });

  it("says how each wallet stands on this device, behind an icon", () => {
    renderSettings([main, trading, metamask, privyEvm]);
    for (const [item, status] of [
      [main, "Connected"],
      [trading, "Other account open"],
      [metamask, "Not connected"],
      [privyEvm, "Signed in"],
    ] as const)
      expect(
        within(rowFor(item)).getByText(status).querySelector("svg"),
      ).not.toBeNull();
  });

  it("opens Manage from the row and runs its missing step from there", async () => {
    const onActivate = vi.fn();
    renderSettings([main, trading], { onActivate });
    const sheet = await manage(trading);
    expect(onActivate).not.toHaveBeenCalled();
    click(sheet, "Switch in Rabby");
    expect(onActivate).toHaveBeenCalledWith([trading]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes Manage once its wallet leaves the account", async () => {
    const { rerender } = renderSettings([main, trading]);
    await manage(trading);
    rerender(
      <AccountManagement
        user={{ id: "user-1", displayName: "Aron" }}
        rows={[main]}
        signInMethods={[]}
        pending={null}
      />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("verifies a connected address that is not in the account", () => {
    const onVerify = vi.fn();
    const fresh = row("0x77c1000000000000000000000000000000000a20e", {
      linked: false,
      connected: false,
      linkedWalletId: undefined,
    });
    renderSettings([main], { onVerify, unlinked: fresh });
    expect(rowFor(fresh)).toHaveTextContent("Verify to add it");
    fireEvent.click(rowFor(fresh));
    expect(onVerify).toHaveBeenCalledTimes(1);
  });

  it("offers a wallet app's actions in Manage, Remove alone at the bottom", async () => {
    const onRemove = vi.fn();
    const onDisconnect = vi.fn();
    const onRename = vi.fn(async () => true);
    renderSettings([main, trading], { onRemove, onDisconnect, onRename });
    // Not connected here, so there is nothing to sign out of.
    expect(actionsOf(await manage(trading))).toEqual([
      "Switch in Rabby",
      "Rename",
      "Remove from account",
    ]);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const sheet = await manage(main);
    expect(actionsOf(sheet)).toEqual([
      "Rename",
      "Sign out on this device",
      "Remove from account",
    ]);
    click(sheet, "Remove from account");
    expect(onRemove).toHaveBeenCalledWith([main]);
    click(await manage(main), "Sign out on this device");
    expect(onDisconnect).toHaveBeenCalledWith([main]);
  });

  it("renames in a dialog: Cancel discards, Enter saves", async () => {
    const onRename = vi.fn(async () => true);
    renderSettings([main], { onRename });
    const sheet = await manage(main);
    click(sheet, "Rename");
    const dialog = await screen.findByRole("dialog", { name: "Rename wallet" });
    const input = within(dialog).getByRole("textbox", { name: "Name" });
    expect(input).toHaveValue("Main");
    // Unchanged, there is nothing to save.
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(input, { target: { value: "Savings" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Rename wallet" })).toBeNull();

    click(sheet, "Rename");
    const again = await screen.findByRole("textbox", { name: "Name" });
    fireEvent.change(again, { target: { value: "Savings" } });
    await act(async () => {
      fireEvent.submit(again);
    });
    expect(onRename).toHaveBeenCalledWith([main], "Savings");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename wallet" }),
      ).toBeNull(),
    );
  });

  it("picks the wallet in use on one family from the strip", async () => {
    const onActivate = vi.fn();
    renderSettings([main, privyEvm, privySvm], { onActivate });
    fireEvent.click(screen.getByRole("button", { name: "EVM wallet: Main" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Privy 0x13/ }));
    expect(onActivate).toHaveBeenCalledWith([privyEvm]);
  });

  it("still picks another wallet when the chosen one is not connected", async () => {
    const onActivate = vi.fn();
    const waiting = { ...metamask, chosen: true };
    renderSettings([waiting, privyEvm], { onActivate });
    const strip = screen.getByRole("button", { name: "EVM wallet: MetaMask" });
    expect(strip).toHaveTextContent("Connect");
    fireEvent.click(strip);
    fireEvent.click(await screen.findByRole("button", { name: /^Privy 0x13/ }));
    expect(onActivate).toHaveBeenLastCalledWith([privyEvm]);
    // Its own step is on its line in the list.
    fireEvent.click(strip);
    fireEvent.click(
      await screen.findByRole("button", { name: /^MetaMask 0x4f02/i }),
    );
    expect(onActivate).toHaveBeenLastCalledWith([waiting]);
  });

  it("offers sign-out and removal of a login in Manage", async () => {
    const onSignOutProvider = vi.fn();
    const onRemoveLogin = vi.fn();
    renderSettings([privyEvm, privySvm], { onSignOutProvider, onRemoveLogin });
    const sheet = await manage(privyEvm);
    expect(sheet).toHaveTextContent("aron@megyeri.eu · EVM + SVM");
    expect(actionsOf(sheet)).toEqual([
      "Sign out on this device",
      "Remove from account",
    ]);
    click(sheet, "Sign out on this device");
    expect(onSignOutProvider).toHaveBeenCalledTimes(1);
    click(await manage(privyEvm), "Remove from account");
    expect(onRemoveLogin).toHaveBeenCalledTimes(1);
  });

  it("opens the add sheet from the section header", () => {
    const onAddWallet = vi.fn();
    renderSettings([], { onAddWallet, signInMethods: [] });
    fireEvent.click(screen.getByRole("button", { name: "Add a wallet" }));
    expect(onAddWallet).toHaveBeenCalledTimes(1);
  });

  it("renames the account from the profile row", async () => {
    const onRenameAccount = vi.fn(async () => undefined);
    renderSettings([], {
      onRenameAccount,
      signInMethods: [],
      user: { id: "user-1", displayName: "Aron", email: "aron@megyeri.eu" },
    });
    expect(
      screen.getByRole("button", { name: /Copy email/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Rename account",
    });
    const input = within(dialog).getByRole("textbox", { name: "Name" });
    fireEvent.change(input, { target: { value: "Aron Aomi" } });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    });
    expect(onRenameAccount).toHaveBeenCalledWith("Aron Aomi");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("uses the verified email over a generated provider name", () => {
    renderSettings([], {
      signInMethods: [],
      user: {
        id: "user-1",
        displayName: "Privy user",
        email: "cecilia@example.com",
      },
    });
    expect(screen.getByText("cecilia@example.com")).toBeInTheDocument();
    expect(screen.queryByText("Privy user")).not.toBeInTheDocument();
  });
});

describe("Agent wallets band", () => {
  it("sits at the bottom of the wallets card, below the sign-in wallets", () => {
    renderSettings([main], {
      agentWallets: <div data-testid="agent-band">Agent wallets</div>,
    });
    const card = screen.getByTestId("agent-band").parentElement!;
    expect(card.lastElementChild).toBe(screen.getByTestId("agent-band"));
    expect(card.textContent?.indexOf("Sign-in wallets")).toBeLessThan(
      card.textContent?.indexOf("Agent wallets") ?? -1,
    );
  });

  it("is not shown without agent wallet support", () => {
    renderSettings([main]);
    expect(screen.queryByText("Agent wallets")).toBeNull();
  });
});
