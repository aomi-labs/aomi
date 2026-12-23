import { describe, expect, it } from "vitest";
import {
  planWalletActivation,
  resolveWalletState,
  type WalletStateInput,
} from "./wallet-state";

const METAMASK = "0xAAaa000000000000000000000000000000000001";
const RABBY = "0xBBbb000000000000000000000000000000000002";

const external = (id: string, address: string) =>
  ({ id, family: "evm", address, kind: "external" }) as const;

const linkedEvm = (id: string, address: string) =>
  ({ id, family: "evm", address }) as const;
const key = (address: string) => `evm:${address.toLowerCase()}`;
const actionKinds = (actions: readonly { kind: string }[]) =>
  actions.map((action) => action.kind);

const PRIVY_LINKED = "0xb3ec00000000000000000000000000000000ebd0";
const PRIVY_CLIENT = "0xdc27000000000000000000000000000000000e12";

function input(overrides: Partial<WalletStateInput>): WalletStateInput {
  return {
    account: { id: "acct-1", status: "ready" },
    linked: [],
    connections: [],
    mountedProviders: [],
    selection: {},
    ...overrides,
  };
}

describe("operating wallet", () => {
  it("operates the sole wallet that is both linked and connected", () => {
    const state = resolveWalletState(
      input({
        linked: [{ id: "w1", family: "evm", address: METAMASK }],
        connections: [
          {
            id: "c1",
            family: "evm",
            address: METAMASK.toLowerCase(),
            kind: "external",
          },
        ],
      }),
    );

    expect(state.operating.evm).toBe(`evm:${METAMASK.toLowerCase()}`);
    expect(state.wallets).toEqual([
      expect.objectContaining({
        state: "ready",
        operating: true,
        linkedWalletId: "w1",
        connectionId: "c1",
        actions: [
          { kind: "disconnect", connectionId: "c1" },
          { kind: "unlink", linkedWalletId: "w1" },
        ],
      }),
    ]);
  });

  it("never operates a connected wallet the account has not linked", () => {
    const state = resolveWalletState(
      input({ connections: [external("c1", RABBY)] }),
    );

    expect(state.operating.evm).toBeUndefined();
    expect(state.wallets).toEqual([
      expect.objectContaining({
        state: "unlinked",
        operating: false,
      }),
    ]);
    expect(actionKinds(state.wallets[0].actions)).toEqual([
      "link",
      "disconnect",
    ]);
    expect(state.wallets[0].actions).toContainEqual({
      kind: "link",
      connectionId: "c1",
    });
  });

  it("operates nothing until the user chooses between several eligible wallets", () => {
    const state = resolveWalletState(
      input({
        linked: [linkedEvm("w1", METAMASK), linkedEvm("w2", RABBY)],
        connections: [external("c1", METAMASK), external("c2", RABBY)],
      }),
    );

    expect(state.operating.evm).toBeUndefined();
    expect(state.wallets.map((wallet) => actionKinds(wallet.actions))).toEqual([
      ["select", "disconnect", "unlink"],
      ["select", "disconnect", "unlink"],
    ]);
  });

  it("restores the stored selection, so connecting another wallet never takes over", () => {
    const state = resolveWalletState(
      input({
        linked: [linkedEvm("w1", METAMASK), linkedEvm("w2", RABBY)],
        connections: [external("c2", RABBY), external("c1", METAMASK)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.operating.evm).toBe(key(METAMASK));
  });

  it("uses the only connected wallet while the saved selection is unavailable", () => {
    const state = resolveWalletState(
      input({
        linked: [linkedEvm("w1", METAMASK), linkedEvm("w2", RABBY)],
        connections: [external("c2", RABBY)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.operating.evm).toBe(key(RABBY));
    expect(state.clearSelection).toEqual([]);
    // The stand-in is in memory only; the saved MetaMask choice is kept.
    expect(state.persist).toEqual({});
    expect(state.wallets).toContainEqual(
      expect.objectContaining({
        key: key(METAMASK),
        state: "offline",
        reason: "disconnected",
      }),
    );
    expect(state.wallets.find((wallet) => wallet.key === key(RABBY))).toEqual(
      expect.objectContaining({ operating: true, connected: true }),
    );
    expect(
      actionKinds(
        state.wallets.find((wallet) => wallet.key === key(METAMASK))!.actions,
      ),
    ).toEqual(["connect", "unlink"]);
  });

  it("clears a selection whose wallet was unlinked, then treats it as absent", () => {
    const state = resolveWalletState(
      input({
        linked: [linkedEvm("w2", RABBY)],
        connections: [external("c1", METAMASK), external("c2", RABBY)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.clearSelection).toEqual(["evm"]);
    expect(state.operating.evm).toBe(key(RABBY));
    expect(state.persist.evm).toBe(key(RABBY));
  });

  it("decides nothing while the account's wallets are still loading", () => {
    const state = resolveWalletState(
      input({
        account: { id: "acct-1", status: "loading" },
        connections: [external("c1", METAMASK)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.operating.evm).toBeUndefined();
    expect(state.clearSelection).toEqual([]);
    expect(state.wallets).toEqual([
      expect.objectContaining({ state: "loading" }),
    ]);
    expect(actionKinds(state.wallets[0].actions)).toEqual(["disconnect"]);
  });

  it("does not operate stale linked data while the account reloads", () => {
    const state = resolveWalletState(
      input({
        account: { id: "acct-1", status: "loading" },
        linked: [linkedEvm("w1", METAMASK)],
        connections: [external("c1", METAMASK)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets).toEqual([
      expect.objectContaining({ state: "loading", operating: false }),
    ]);
  });

  it("keeps the selection through an account reload with nothing connected", () => {
    const state = resolveWalletState(
      input({
        account: { id: "acct-1", status: "loading" },
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.clearSelection).toEqual([]);
  });

  it("shows an account refresh failure instead of checking indefinitely", () => {
    const state = resolveWalletState(
      input({
        account: { id: "acct-1", status: "error" },
        linked: [linkedEvm("w1", METAMASK)],
        connections: [external("c1", METAMASK)],
        selection: { evm: key(METAMASK) },
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.clearSelection).toEqual([]);
    expect(state.wallets[0]).toEqual(
      expect.objectContaining({
        state: "offline",
        reason: "account_error",
        connected: true,
        linked: true,
        actions: [],
      }),
    );
  });

  it("lets a guest operate a connected external wallet they chose", () => {
    const state = resolveWalletState(
      input({
        account: null,
        connections: [external("c1", METAMASK), external("c2", RABBY)],
        selection: { evm: key(RABBY) },
      }),
    );

    expect(state.operating.evm).toBe(key(RABBY));
    expect(state.clearSelection).toEqual([]);
    expect(state.wallets.map((wallet) => wallet.state)).toEqual([
      "guest",
      "guest",
    ]);
    expect(state.wallets.map((wallet) => actionKinds(wallet.actions))).toEqual([
      ["select", "link", "disconnect"],
      ["link", "disconnect"],
    ]);
  });
});

const privyLinked = {
  id: "w1",
  family: "evm",
  address: PRIVY_LINKED,
  kind: "embedded",
  provider: "privy",
} as const;
const privySession = (address: string, signerReady: boolean) =>
  ({
    id: "privy-session",
    family: "evm",
    address,
    kind: "embedded",
    provider: "privy",
    signerReady,
  }) as const;

describe("embedded wallets", () => {
  it("does not publish one before account exchange completes", () => {
    const state = resolveWalletState(
      input({
        account: null,
        connections: [privySession(PRIVY_CLIENT, true)],
        mountedProviders: ["privy"],
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets).toEqual([
      expect.objectContaining({ state: "loading", operating: false }),
    ]);
  });

  it("flags a client address the account never attested, and never operates it", () => {
    const state = resolveWalletState(
      input({
        linked: [
          {
            id: "w1",
            family: "evm",
            address: PRIVY_LINKED,
            kind: "embedded",
            provider: "privy",
          },
        ],
        connections: [
          {
            id: "privy-session",
            family: "evm",
            address: PRIVY_CLIENT,
            kind: "embedded",
            provider: "privy",
            signerReady: true,
          },
        ],
        mountedProviders: ["privy"],
      }),
    );

    expect(state.operating.evm).toBeUndefined();
    expect(state.wallets).toEqual([
      expect.objectContaining({
        key: key(PRIVY_LINKED),
        state: "mismatch",
      }),
    ]);
    expect(actionKinds(state.wallets[0].actions)).toEqual(["reauthenticate"]);
  });

  it("is loading, not mismatched, while the provider has no signer yet", () => {
    const state = resolveWalletState(
      input({
        linked: [privyLinked],
        connections: [privySession(PRIVY_LINKED, false)],
        mountedProviders: ["privy"],
      }),
    );

    expect(state.operating.evm).toBeUndefined();
    expect(state.wallets).toEqual([
      expect.objectContaining({ state: "loading", operating: false }),
    ]);
  });

  it("shows a settled missing Privy signer as unavailable", () => {
    const state = resolveWalletState(
      input({
        linked: [privyLinked],
        connections: [privySession(PRIVY_LINKED, false)],
        mountedProviders: ["privy"],
        providerSettled: (family, provider) =>
          family === "evm" && provider === "privy",
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets[0]).toEqual(
      expect.objectContaining({
        state: "offline",
        reason: "signer_unavailable",
        actions: [{ kind: "reauthenticate", provider: "privy" }],
      }),
    );
  });

  it("shows a linked Solana wallet without a settled provider connection as unavailable", () => {
    const state = resolveWalletState(
      input({
        linked: [
          {
            id: "solana-wallet",
            family: "svm",
            address: "SolanaWallet",
            kind: "embedded",
            provider: "privy",
          },
        ],
        mountedProviders: ["privy"],
        providerSettled: (family, provider) =>
          family === "svm" && provider === "privy",
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets[0]).toEqual(
      expect.objectContaining({
        state: "offline",
        reason: "signer_unavailable",
        connected: false,
        linked: true,
      }),
    );
  });

  it("can select a hydrated Privy signer while an external signer is active", () => {
    const state = resolveWalletState(
      input({
        linked: [privyLinked],
        connections: [
          { ...privySession(PRIVY_LINKED, false), signerSelectable: true },
        ],
        mountedProviders: ["privy"],
        providerSettled: () => true,
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets[0]).toEqual(
      expect.objectContaining({
        state: "offline",
        reason: "selection_required",
        actions: [{ kind: "select", walletKey: key(PRIVY_LINKED) }],
        pendingStep: null,
      }),
    );
    // Activating it selects the signer; it never asks Privy to log in again.
    expect(planWalletActivation(state.wallets, key(PRIVY_LINKED))).toEqual({
      kind: "select",
      accountId: state.wallets[0]!.connectionId,
    });
    const afterSelection = resolveWalletState(
      input({
        linked: [privyLinked],
        connections: [privySession(PRIVY_LINKED, true)],
        mountedProviders: ["privy"],
        selection: { evm: key(PRIVY_LINKED) },
      }),
    );
    expect(afterSelection.operating.evm).toBe(key(PRIVY_LINKED));
  });

  it("waits for the provider before judging a different embedded address", () => {
    const state = resolveWalletState(
      input({
        linked: [privyLinked],
        connections: [privySession(PRIVY_CLIENT, false)],
        mountedProviders: ["privy"],
      }),
    );

    expect(state.operating).toEqual({});
    expect(state.wallets).toEqual([
      expect.objectContaining({ state: "loading", operating: false }),
    ]);
  });

  it("cannot be connected on a host that does not mount its provider", () => {
    const state = resolveWalletState(
      input({ linked: [privyLinked], mountedProviders: ["other"] }),
    );

    expect(state.wallets).toEqual([
      expect.objectContaining({
        state: "offline",
        reason: "provider_unavailable",
      }),
    ]);
    expect(actionKinds(state.wallets[0].actions)).toEqual(["unlink"]);
  });
});

describe("active address and the step it needs", () => {
  const MAIN = "0xda65000000000000000000000000000000003cf0";
  const TRADING = "0x12a4000000000000000000000000000000009b3f";
  const NEW = "0x77c100000000000000000000000000000000a20e";

  it("keeps the saved address chosen, not active, while its app is on an unlinked one", () => {
    const state = resolveWalletState(
      input({
        linked: [
          { ...linkedEvm("w1", MAIN), walletApp: "Rabby" },
          {
            ...linkedEvm("w2", TRADING),
            label: "Trading",
            walletApp: "Rabby",
          },
        ],
        connections: [{ ...external("rabby#new", NEW), walletName: "Rabby" }],
        selection: { evm: key(MAIN) },
      }),
    );
    const main = state.wallets.find((row) => row.key === key(MAIN))!;
    const trading = state.wallets.find((row) => row.key === key(TRADING))!;
    const added = state.wallets.find((row) => row.key === key(NEW))!;
    expect(state.operating.evm).toBeUndefined();
    expect(main).toMatchObject({
      active: false,
      chosen: true,
      operating: false,
      brand: "Rabby",
      pendingStep: "switch",
    });
    // Renaming an offline address keeps its app.
    expect(main.label).toBeUndefined();
    expect(trading).toMatchObject({
      label: "Trading",
      brand: "Rabby",
      pendingStep: "switch",
    });
    expect(added).toMatchObject({ state: "unlinked", pendingStep: null });
  });

  it("makes a usable address active when the chosen one is not", () => {
    const state = resolveWalletState(
      input({
        linked: [
          { ...linkedEvm("w1", MAIN), walletApp: "Rabby" },
          { ...linkedEvm("w3", METAMASK), walletApp: "MetaMask" },
        ],
        connections: [
          { ...external("mm#1", METAMASK), walletName: "MetaMask" },
        ],
        selection: { evm: key(MAIN) },
      }),
    );
    const [main, metamask] = ["w1", "w3"].map(
      (id) => state.wallets.find((row) => row.linkedWalletId === id)!,
    );
    expect(state.operating.evm).toBe(key(METAMASK));
    expect(metamask).toMatchObject({ active: true, chosen: false });
    expect(main).toMatchObject({ active: false, chosen: true });
    // The saved choice stays; the stand-in is not saved over it.
    expect(state.persist.evm).toBeUndefined();
  });

  it("plans activation: instant, select, switch in the app, or connect", () => {
    const state = resolveWalletState(
      input({
        linked: [
          { ...linkedEvm("w1", MAIN), walletApp: "Rabby" },
          {
            ...linkedEvm("w2", TRADING),
            label: "Trading",
            walletApp: "Rabby",
          },
          { ...linkedEvm("w3", METAMASK), walletApp: "MetaMask" },
          { ...linkedEvm("w4", RABBY), label: "Main" },
        ],
        connections: [
          { ...external("rabby#main", MAIN), walletName: "Rabby" },
          { ...external("coinbase#x", RABBY), walletName: "Coinbase" },
        ],
        selection: { evm: key(MAIN) },
      }),
    );
    expect(planWalletActivation(state.wallets, key(MAIN))).toEqual({
      kind: "active",
    });
    expect(planWalletActivation(state.wallets, key(RABBY))).toEqual({
      kind: "select",
      accountId: "coinbase#x",
    });
    expect(planWalletActivation(state.wallets, key(TRADING))).toEqual({
      kind: "switch",
      appAccountId: "rabby#main",
    });
    expect(planWalletActivation(state.wallets, key(METAMASK))).toEqual({
      kind: "connect",
    });
    expect(planWalletActivation(state.wallets, key(NEW))).toBeNull();
  });
});

describe("agent wallets", () => {
  const AGENT = "0x7a3f00000000000000000000000000000000c41e";
  const agent = {
    id: "12",
    family: "evm",
    address: AGENT,
    kind: "agent",
    provider: "privy",
  } as const;
  const metamask = { id: "w1", family: "evm", address: METAMASK } as const;
  const metamaskConnection = external("c1", METAMASK.toLowerCase());

  it("is ready with no connection once the account is, and offers only a pick", () => {
    const state = resolveWalletState(
      input({ linked: [agent, metamask], connections: [metamaskConnection] }),
    );
    const row = state.wallets.find((wallet) => wallet.key === key(AGENT))!;
    expect(row).toMatchObject({
      kind: "agent",
      state: "ready",
      connected: false,
      linked: true,
      pendingStep: null,
    });
    expect(row.connectionId).toBeUndefined();
    expect(row.actions).toEqual([{ kind: "select", walletKey: key(AGENT) }]);
    // Never the default: the connected browser wallet operates.
    expect(state.operating.evm).toBe(key(METAMASK));
  });

  it("waits for the account before it is ready", () => {
    const loading = resolveWalletState(
      input({ account: { id: "acct-1", status: "loading" }, linked: [agent] }),
    );
    expect(loading.wallets[0]).toMatchObject({ state: "loading", actions: [] });
  });

  it("is never the sole-wallet default nor a stand-in for an unreachable pick", () => {
    const alone = resolveWalletState(input({ linked: [agent] }));
    expect(alone.operating.evm).toBeUndefined();
    expect(alone.persist.evm).toBeUndefined();

    const standIn = resolveWalletState(
      input({
        linked: [agent, metamask],
        selection: { evm: key(METAMASK) },
      }),
    );
    expect(standIn.operating.evm).toBeUndefined();
  });

  it("operates once picked, without unlink or disconnect", () => {
    const state = resolveWalletState(
      input({
        linked: [agent, metamask],
        connections: [metamaskConnection],
        selection: { evm: key(AGENT) },
      }),
    );
    expect(state.operating.evm).toBe(key(AGENT));
    expect(state.persist.evm).toBe(key(AGENT));
    const row = state.wallets.find((wallet) => wallet.key === key(AGENT))!;
    expect(row).toMatchObject({ active: true, operating: true, actions: [] });
  });

  it("plans a pick with no connector step", () => {
    const state = resolveWalletState(
      input({ linked: [agent, metamask], connections: [metamaskConnection] }),
    );
    expect(planWalletActivation(state.wallets, key(AGENT))).toEqual({
      kind: "agent",
      family: "evm",
    });
    const picked = resolveWalletState(
      input({ linked: [agent], selection: { evm: key(AGENT) } }),
    );
    expect(planWalletActivation(picked.wallets, key(AGENT))).toEqual({
      kind: "active",
    });
  });
});
