import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AomiWalletKitComposerProps } from "@/wallet/composer/types";
import { AomiPrivyAdapterProvider } from "./privy-adapter-provider";
import { WalletAuthPublisherContext } from "@/wallet/providers/auth-store";
import { createInitialState } from "@/wallet/registry/reducer";
import type { AomiWalletKit } from "@/wallet/types";
import { resolveWalletState } from "@/wallet/composer/wallet-state";

const EOA = "0x1111111111111111111111111111111111111111";
const SMART = "0x2222222222222222222222222222222222222222";
const EXTERNAL = "0x3333333333333333333333333333333333333333";
const fixture = vi.hoisted(() => ({
  props: null as AomiWalletKitComposerProps | null,
  ready: true,
  authenticated: true,
  hydrated: true,
  external: false,
  detached: false,
  dropped: [] as string[],
  smart: false,
  userEoa: true,
  subject: "privy-user",
  svmSigning: true,
  svmWallets: null as unknown[] | null,
  svmSignHook: null as
    | (() => { signTransaction: () => Promise<unknown> })
    | null,
  embeddedSvm: [] as Array<{ signTransaction?: unknown }>,
  identityToken: "signed-identity-token" as string | null,
  logout: vi.fn(),
  smartChain: 1,
  accessToken: vi.fn(async () => "signed-access-token"),
  smartSign: vi.fn().mockResolvedValue("0xsmart-signature"),
  smartSend: vi.fn().mockResolvedValue("0xsmart-tx"),
  embeddedSource: vi.fn(),
  providerRequest: vi.fn().mockResolvedValue("0xsignature"),
}));
vi.mock("@aomi-labs/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/react")>()),
  useUser: () => ({ setUser: publishUser }),
}));
const publishUser = vi.fn();
vi.mock("@/wallet/composer/aomi-wallet-kit-composer", () => ({
  AomiWalletKitComposer: (props: AomiWalletKitComposerProps) => {
    fixture.props = props;
    return props.children;
  },
}));
vi.mock("@/wallet/account/use-resolved-account-runtime", () => ({
  useResolvedAccountRuntime: () => undefined,
}));
vi.mock("@/wallet/network-preferences", () => ({
  useAomiWalletNetworkPreferences: () => ({
    supportedSolanaNetworks: [],
    selectedSolanaNetwork: { rpcHttpUrl: "http://solana.test" },
  }),
}));
vi.mock("@/wallet/providers/sources/embedded-session-source", () => ({
  useEmbeddedSessionSource: (...args: unknown[]) =>
    fixture.embeddedSource(...args),
}));
vi.mock("./privy-sdk", () => ({
  privySdk: () => ({
    auth: {
      usePrivy: () => ({
        ready: fixture.ready,
        authenticated: fixture.authenticated,
        user: {
          id: fixture.subject,
          smartWallet: fixture.smart ? { address: SMART } : undefined,
        },
        logout: fixture.logout,
        getAccessToken: fixture.accessToken,
      }),
      useIdentityToken: () => ({ identityToken: fixture.identityToken }),
      useModalStatus: () => ({ isOpen: false }),
      useWallets: () => ({ wallets: [], ready: fixture.hydrated }),
      useSignTransaction: () => ({ signTransaction: vi.fn() }),
    },
    smartWallets: {
      useSmartWallets: () => ({
        client: fixture.smart
          ? {
              account: { address: SMART },
              signTypedData: fixture.smartSign,
              sendTransaction: fixture.smartSend,
            }
          : undefined,
        getClientForChain: async () => ({
          chain: { id: fixture.smartChain },
          account: { address: SMART },
          sendTransaction: fixture.smartSend,
        }),
      }),
    },
    solana: {
      useSolanaWallets: () => ({
        ready: true,
        wallets: fixture.svmWallets ?? [
          {
            address: "SolanaWallet",
            linked: true,
            walletClientType: "privy",
            signMessage: fixture.svmSigning ? vi.fn() : undefined,
            signTransaction: fixture.svmSigning ? vi.fn() : undefined,
          },
        ],
      }),
      useSignTransaction: () =>
        fixture.svmSignHook?.() ??
        (fixture.svmSigning ? { signTransaction: vi.fn() } : null),
    },
  }),
}));
vi.mock("./privy-auth", () => ({
  pickPrivyEmbeddedEvmWallet: () =>
    fixture.hydrated
      ? {
          address: EOA,
          getEthereumProvider: async () => ({
            request: fixture.providerRequest,
          }),
        }
      : undefined,
  pickPrivyEmbeddedEvmUserWallet: () =>
    fixture.userEoa ? { address: EOA } : undefined,
  inferPrivyAuthMethod: () => "email",
  inferPrivyPrimaryLabel: () => "test@example.com",
  privyLoginMethodsToOptions: () => [],
}));
vi.mock("@/wallet/runtime/evm/wallet-runtime", () => ({
  useEvmWalletRuntime: () => ({
    registryStore: { dispatch: vi.fn() },
    registryState: {
      intents: {
        providerSessionDetached: fixture.detached,
        droppedAddresses: fixture.dropped,
      },
    },
    shouldUseExternalSigner: fixture.external,
    activeEvmConnection: fixture.external ? { address: EXTERNAL } : undefined,
    signTypedDataAsync: fixture.external ? vi.fn() : undefined,
    sendTransactionAsync: fixture.external ? vi.fn() : undefined,
    chainsById: {},
  }),
}));
vi.mock("@/wallet/runtime/svm/wallet-runtime", () => ({
  useSafeSvmWallet: () => ({}),
  useMergedSvmWallet: (
    _external: unknown,
    embedded: { signTransaction?: unknown },
  ) => {
    fixture.embeddedSvm.push(embedded);
    return embedded;
  },
  useSvmWalletRuntime: () => ({ execution: {}, identity: () => ({}) }),
}));

beforeEach(() => {
  Object.assign(fixture, {
    props: null,
    ready: true,
    authenticated: true,
    hydrated: true,
    external: false,
    detached: false,
    dropped: [],
    smart: false,
    userEoa: true,
    subject: "privy-user",
    svmSigning: true,
    svmWallets: null,
    svmSignHook: null,
    embeddedSvm: [],
    identityToken: "signed-identity-token",
  });
  fixture.smartSend.mockReset().mockResolvedValue("0xsmart-tx");
  fixture.smartSign.mockReset().mockResolvedValue("0xsmart-signature");
  fixture.embeddedSource.mockClear();
  fixture.providerRequest.mockClear();
  fixture.accessToken.mockClear();
  fixture.logout.mockClear();
  fixture.smartChain = 1;
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});
function mount(execution?: import("@/wallet/config/types").ExecutionConfig) {
  render(
    <AomiPrivyAdapterProvider supportedChains={[]} execution={execution}>
      wallets
    </AomiPrivyAdapterProvider>,
  );
  return fixture.props!.execution;
}

describe("Privy signer readiness", () => {
  it("exchanges the signed identity token when the SDK provides it", async () => {
    mount();
    await expect(fixture.props!.auth.getCredential?.()).resolves.toEqual({
      provider: "privy",
      tokenKind: "identity_token",
      providerToken: "signed-identity-token",
    });
    expect(fixture.accessToken).not.toHaveBeenCalled();
  });
  it("falls back to the access token without an identity token", async () => {
    fixture.identityToken = null;
    mount();
    await expect(fixture.props!.auth.getCredential?.()).resolves.toEqual({
      provider: "privy",
      tokenKind: "access_token",
      providerToken: "signed-access-token",
    });
    expect(fixture.accessToken).toHaveBeenCalledOnce();
  });
  it("makes exact hydrated linked EVM and SVM wallets eligible to operate", () => {
    const execution = mount();
    const linked = [
      {
        id: "evm",
        family: "evm" as const,
        address: EOA,
        kind: "embedded" as const,
        provider: "privy",
      },
      {
        id: "svm",
        family: "svm" as const,
        address: "SolanaWallet",
        kind: "embedded" as const,
        provider: "privy",
      },
    ];
    const state = resolveWalletState({
      account: { id: "account", status: "ready" },
      linked,
      connections: linked.map((wallet) => ({
        ...wallet,
        signerReady: execution.canSignFor?.(wallet.family, wallet.address),
      })),
      mountedProviders: ["privy"],
      selection: {},
    });
    expect(
      state.wallets.map((wallet) => [wallet.state, wallet.operating]),
    ).toEqual([
      ["ready", true],
      ["ready", true],
    ]);
    expect(execution.canSignFor?.("evm", SMART)).toBe(false);
    expect(execution.canSignFor?.("svm", "solanawallet")).toBe(false);
  });
  it.each([
    "booting",
    "signed out",
    "unhydrated",
    "detached",
    "dropped",
    "external active",
  ])("does not claim an embedded EOA signer when %s", (condition) => {
    if (condition === "booting") fixture.ready = false;
    if (condition === "signed out") fixture.authenticated = false;
    if (condition === "unhydrated") fixture.hydrated = false;
    if (condition === "detached") fixture.detached = true;
    if (condition === "dropped") fixture.dropped = [EOA];
    if (condition === "external active") fixture.external = true;
    const execution = mount();
    expect(execution.canSignFor?.("evm", EOA)).toBe(false);
    expect(execution.canSelectFor?.("evm", EOA)).toBe(
      condition === "external active",
    );
  });
  it("reports settled Privy wallet lists independently by family", () => {
    fixture.hydrated = false;
    const execution = mount();
    expect(execution.providerSettled?.("evm", "privy")).toBe(false);
    expect(execution.providerSettled?.("svm", "privy")).toBe(true);
    expect(execution.providerSettled?.("evm", "other")).toBe(false);
  });
  it("keeps the Solana wallet stable while Privy's sign hook churns", () => {
    // Privy's Solana useSignTransaction returns a new object every render.
    fixture.svmWallets = [
      {
        address: "SolanaWallet",
        linked: true,
        walletClientType: "privy",
        signTransaction: vi.fn(),
      },
    ];
    fixture.svmSignHook = () => ({ signTransaction: vi.fn() });
    const view = render(
      <AomiPrivyAdapterProvider supportedChains={[]}>
        wallets
      </AomiPrivyAdapterProvider>,
    );
    view.rerender(
      <AomiPrivyAdapterProvider supportedChains={[]}>
        wallets
      </AomiPrivyAdapterProvider>,
    );
    const [first, ...rest] = fixture.embeddedSvm;
    expect(rest.length).toBeGreaterThan(0);
    for (const later of rest) expect(later).toBe(first);
  });
  it("waits for Solana signing methods", () => {
    fixture.svmSigning = false;
    expect(mount().canSignFor?.("svm", "SolanaWallet")).toBe(false);
  });
  it("does not substitute a different Solana wallet when the selected address disappears", () => {
    const host = () => (
      <AomiPrivyAdapterProvider supportedChains={[]}>
        wallets
      </AomiPrivyAdapterProvider>
    );
    const view = render(host());
    expect(fixture.props!.execution.canSignFor?.("svm", "SolanaWallet")).toBe(
      true,
    );
    fixture.svmWallets = [
      {
        address: "OtherWallet",
        linked: true,
        walletClientType: "privy",
        signMessage: vi.fn(),
      },
    ];
    view.rerender(host());
    expect(fixture.props!.execution.canSignFor?.("svm", "OtherWallet")).toBe(
      false,
    );
  });

  it("retires login, credentials and signer readiness with the old subject", async () => {
    const host = () => (
      <AomiPrivyAdapterProvider supportedChains={[]}>
        wallets
      </AomiPrivyAdapterProvider>
    );
    const view = render(host());
    const previous = fixture.props!;
    fixture.subject = "another-user";
    view.rerender(host());
    expect(previous.execution.canSignFor?.("evm", EOA)).toBe(false);
    await expect(previous.auth.getCredential?.()).resolves.toBeNull();
    await expect(
      previous.execution.evm.signTypedData!({ signer: EOA }),
    ).rejects.toThrow("Provider signer changed");
    expect(fixture.providerRequest).not.toHaveBeenCalled();
    await previous.auth.logout?.();
    expect(fixture.logout).not.toHaveBeenCalled();
    await fixture.props!.auth.logout?.();
    expect(fixture.logout).toHaveBeenCalledTimes(1);
  });

  it("keeps an external signer independent from provider detach", () => {
    fixture.external = true;
    fixture.detached = true;
    const execution = mount();
    expect(execution.canSignFor?.("evm", EOA)).toBe(false);
    expect(execution.canSignFor?.("evm", EXTERNAL)).toBe(true);
  });

  it("does not use a smart client from a different chain", async () => {
    fixture.smart = true;
    fixture.userEoa = false;
    fixture.smartChain = 8453;
    const execution = mount();
    await expect(
      execution.evm.sendTransaction!({
        to: EOA,
        value: "0",
        data: "0x",
        chainId: 1,
      }),
    ).rejects.toThrow("account or chain changed");
    expect(fixture.smartSend).not.toHaveBeenCalled();
  });

  it("reports the smart account address when no embedded EOA exists", () => {
    fixture.hydrated = false;
    fixture.smart = true;
    fixture.userEoa = false;
    const execution = mount();
    expect(execution.canSignFor?.("evm", SMART)).toBe(true);
    expect(execution.canSignFor?.("evm", EOA)).toBe(false);
    expect(fixture.embeddedSource).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ up: true, embeddedEvmAddress: SMART }),
    );
  });
  it.each([false, true])(
    "keeps EOA-first identity with a smart wallet (external=%s)",
    (external) => {
      fixture.smart = true;
      fixture.external = external;
      const execution = mount();
      expect(fixture.embeddedSource).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ embeddedEvmAddress: EOA }),
      );
      expect(execution.canSignFor?.("evm", SMART)).toBe(false);
      expect(execution.canSignFor?.("evm", EOA)).toBe(!external);
      expect(execution.canSignFor?.("evm", EXTERNAL)).toBe(external);
      expect(fixture.smartSend).not.toHaveBeenCalled();
      expect(fixture.smartSign).not.toHaveBeenCalled();
    },
  );
  it("honors aa off for smart-wallet readiness and sends", () => {
    fixture.smart = true;
    fixture.hydrated = false;
    fixture.userEoa = false;
    const execution = mount({ aa: "off" });
    expect(execution.canSignFor?.("evm", SMART)).toBe(false);
    expect(execution.evm.sendTransaction).toBeUndefined();
  });
  it("uses the manual smart client for sends and typed data", async () => {
    fixture.smart = true;
    fixture.hydrated = false;
    fixture.userEoa = false;
    const execution = mount();
    await expect(
      execution.evm.sendTransaction!({
        to: EOA,
        value: "0",
        data: "0x",
        chainId: 1,
      }),
    ).resolves.toMatchObject({
      txHash: "0xsmart-tx",
      executionKind: "privy_smart_wallet_4337",
      SmartAccount4337: SMART,
    });
    await expect(
      execution.evm.signTypedData!({
        signer: SMART,
        typed_data: {
          domain: {},
          types: { Test: [{ name: "value", type: "string" }] },
          primaryType: "Test",
          message: { value: "hello" },
        },
      }),
    ).resolves.toEqual({ signature: "0xsmart-signature" });
    expect(fixture.smartSend).toHaveBeenCalledOnce();
    expect(fixture.smartSign).toHaveBeenCalledOnce();
  });
  it("withholds the restored smart methods while an EVM agent operates", async () => {
    fixture.smart = true;
    fixture.hydrated = false;
    fixture.userEoa = false;
    const execution = mount();
    const auth = fixture.props!.auth;
    expect(execution.evm.sendTransaction).toBeTypeOf("function");
    expect(execution.evm.signTypedData).toBeTypeOf("function");
    // The composer consumes a live SDK session. Unmounting it retires the signer.
    const { AomiWalletKitComposer } = await vi.importActual<
      typeof import("@/wallet/composer/aomi-wallet-kit-composer")
    >("@/wallet/composer/aomi-wallet-kit-composer");
    const state = createInitialState();
    state.phase = "stable";
    state.activeByFamily.evm = { family: "evm", address: SMART };
    let kit!: AomiWalletKit;
    render(
      <WalletAuthPublisherContext.Provider
        value={(next) => {
          kit = next;
        }}
      >
        <AomiWalletKitComposer
          auth={auth}
          execution={execution}
          supportedChains={[]}
          evm={{
            ...fixture.props!.evm,
            registryState: state,
            identity: () => ({ address: SMART }),
            accounts: () => [
              {
                id: "smart",
                family: "evm",
                address: SMART,
                walletKind: "embedded",
                provider: "privy",
                active: true,
              },
            ],
            options: [],
          }}
          account={{
            status: "ready",
            user: { id: "smart-agent-guard" },
            linkedAccounts: [],
            refresh: async () => undefined,
            wallets: [
              {
                id: "smart",
                family: "evm",
                address: SMART,
                kind: "embedded",
                provider: "privy",
                linkedVia: "privy",
              },
              {
                id: "agent",
                family: "evm",
                address: EXTERNAL,
                kind: "agent",
                provider: "privy",
                linkedVia: "privy",
              },
            ],
          }}
        >
          wallets
        </AomiWalletKitComposer>
      </WalletAuthPublisherContext.Provider>,
    );
    expect(kit.identity.address).toBe(SMART);
    expect(kit.sendTransaction).toBe(execution.evm.sendTransaction);
    await act(async () => {
      await kit.activateWallet!(`evm:${EXTERNAL}`);
    });
    expect(kit.identity.address).toBe(EXTERNAL);
    expect(kit.sendTransaction).toBeUndefined();
    expect(kit.signTypedData).toBeUndefined();
    expect(fixture.smartSend).not.toHaveBeenCalled();
    expect(fixture.smartSign).not.toHaveBeenCalled();
  });
  it("preserves the exact embedded typed-data signer check", async () => {
    const execution = mount();
    await expect(
      execution.evm.signTypedData!({ signer: SMART }),
    ).rejects.toThrow("not the requested signer");
    expect(fixture.providerRequest).not.toHaveBeenCalled();
  });
  it("sends uint256 bigints to the embedded signer as decimal strings", async () => {
    fixture.providerRequest.mockResolvedValueOnce("0xsignature");
    const execution = mount();
    await expect(
      execution.evm.signTypedData!({
        signer: EOA,
        typed_data: {
          domain: {},
          types: { Grant: [{ name: "salt", type: "uint256" }] },
          primaryType: "Grant",
          message: { salt: BigInt("123456789012345678901234567890") },
        },
      }),
    ).resolves.toEqual({ signature: "0xsignature" });
    const [{ params }] = fixture.providerRequest.mock.calls[0]!;
    expect(JSON.parse(params[1]).message.salt).toBe(
      "123456789012345678901234567890",
    );
  });
  it("signs a domain chain with no network through the embedded provider unchanged", async () => {
    fixture.providerRequest.mockResolvedValueOnce("0xsignature");
    const typedData = {
      domain: {
        name: "Exchange",
        version: "1",
        chainId: 1337,
        verifyingContract: "0x0000000000000000000000000000000000000000",
      },
      types: { Agent: [{ name: "source", type: "string" }] },
      primaryType: "Agent",
      message: { source: "a" },
    };
    const execution = mount();
    await expect(
      execution.evm.signTypedData!({
        signer: EOA,
        typed_data: typedData,
        chainId: 1337,
      }),
    ).resolves.toEqual({ signature: "0xsignature" });
    expect(fixture.providerRequest).toHaveBeenCalledOnce();
    const [{ method, params }] = fixture.providerRequest.mock.calls[0]!;
    expect(method).toBe("eth_signTypedData_v4");
    expect(params[0]).toBe(EOA);
    expect(JSON.parse(params[1])).toEqual(typedData);
  });
});
