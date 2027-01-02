import { createScopedStorage } from "@aomi-labs/client";
import type { ReactNode } from "react";
import type { Chain } from "viem";
import type { WalletPresentationConfig as WalletsConfig } from "@aomi-labs/widget";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const walletKit = vi.hoisted(() => ({
  auth: undefined as unknown,
  wallets: undefined as WalletsConfig | undefined,
  providers: undefined as Record<string, unknown> | undefined,
  account: undefined as unknown,
  choices: undefined as unknown,
  providerMounts: 0,
  throwOnProviderMount: "",
  replace: vi.fn(),
}));

const navigation = vi.hoisted(() => ({
  pathname: "/settings",
  search: "",
  chains: undefined as readonly [Chain, ...Chain[]] | undefined,
}));

vi.mock("@/lib/navigation", () => ({
  usePathname: () => navigation.pathname,
  useSearchParams: () => new URLSearchParams(navigation.search),
  useRouter: () => ({ replace: walletKit.replace }),
}));

vi.mock("@aomi-labs/widget/host-composition", async () => {
  const React = await import("react");
  const { AomiWalletKitProvider } = await vi.importActual<
    typeof import("@aomi-labs/widget/host-composition")
  >("@aomi-labs/widget/host-composition");
  const ProviderOwner = React.createContext(false);
  const WalletSignInOptionsContext = React.createContext<
    readonly { id: string; connect: () => Promise<void> }[]
  >([]);
  function MockSdk({
    auth,
    wallets,
    providers,
    account,
    children,
  }: {
    auth: unknown;
    wallets?: WalletsConfig;
    providers?: Record<string, unknown>;
    account?: unknown;
    children: ReactNode;
  }) {
    if (React.useContext(ProviderOwner)) {
      throw new Error("Multiple PrivyProvider instances found");
    }
    if (walletKit.throwOnProviderMount) {
      throw new Error(walletKit.throwOnProviderMount);
    }
    walletKit.auth = auth;
    walletKit.wallets = wallets;
    walletKit.providers = providers;
    walletKit.account = account;
    const choices = React.useContext(WalletSignInOptionsContext);
    walletKit.choices = choices;
    React.useEffect(() => {
      walletKit.providerMounts += 1;
    }, []);
    return (
      <ProviderOwner.Provider value>
        <div data-testid="wallet-provider-root">
          {choices.map((choice) => (
            <button key={choice.id} onClick={() => void choice.connect()}>
              {choice.id}
            </button>
          ))}
          {children}
        </div>
      </ProviderOwner.Provider>
    );
  }
  return {
    WalletSignInOptionsContext,
    AomiWalletKitProvider: ({
      initializing,
      ...props
    }: {
      initializing?: boolean;
      auth: { provider?: string } | false;
      children: ReactNode;
    }) =>
      initializing ? (
        // Exercise the real loading tree; only the SDK-backed branch is mocked.
        <AomiWalletKitProvider initializing {...props} />
      ) : (
        <MockSdk
          key={(props.auth && props.auth.provider) || "none"}
          {...props}
        />
      ),
    useAomiWalletKit: () => ({ getAccountBearer: vi.fn() }),
    useFullTestnet: (chains: unknown) => ({
      enabled: false,
      routedChains: navigation.chains ?? chains,
      routedChainIds: new Set<number>(),
    }),
  };
});

vi.mock("@aomi-labs/widget/providers/privy", () => ({}));
vi.mock("@aomi-labs/widget/browser-auth", () => ({
  authClient: { useSession: () => ({ data: null }) },
}));
vi.mock("@/components/providers/e2e-wallet-provider", () => ({
  E2EWalletProvider: ({ children }: { children: ReactNode }) => children,
  useE2EWalletSeed: () => null,
}));

describe("WalletProviders Privy configuration", () => {
  afterEach(() => {
    window.localStorage.removeItem("aomi:wallet-provider");
    createScopedStorage({
      backendUrl: window.location.origin,
      agentScope: "portal",
      principal: "privy-app",
    }).remove("walletProvider");
    vi.unstubAllEnvs();
    vi.resetModules();
    walletKit.auth = undefined;
    walletKit.wallets = undefined;
    walletKit.providers = undefined;
    walletKit.account = undefined;
    walletKit.providerMounts = 0;
    walletKit.throwOnProviderMount = "";
    walletKit.replace.mockReset();
    navigation.pathname = "/settings";
    navigation.search = "";
    navigation.chains = undefined;
  });

  it("preserves wallet configuration through chat URL changes while auth selection stays reactive", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    navigation.pathname = "/";
    const { WalletProviders } = await import("./wallet-providers");
    const view = render(<WalletProviders>chat</WalletProviders>);
    await screen.findByRole("button", { name: "more" });
    const original = {
      wallets: walletKit.wallets,
      auth: walletKit.auth,
      providers: walletKit.providers,
      account: walletKit.account,
    };
    for (const search of ["thread=saved-chat", "thread=other-chat", ""]) {
      navigation.search = search;
      view.rerender(<WalletProviders>chat</WalletProviders>);
      expect(walletKit.wallets?.evm).toBe(original.wallets?.evm);
      expect(walletKit.wallets?.solana).toBe(original.wallets?.solana);
      expect(walletKit.auth).toBe(original.auth);
      expect(walletKit.providers).toBe(original.providers);
      expect(walletKit.account).toBe(original.account);
    }
    fireEvent.click(screen.getByRole("button", { name: "more" }));
    await waitFor(() => expect(walletKit.auth).toEqual({ provider: "privy" }));
    expect(walletKit.auth).toEqual({ provider: "privy" });
    expect(walletKit.wallets?.evm).toBe(original.wallets?.evm);
    const { baseSepolia } = await import("wagmi/chains");
    navigation.chains = [baseSepolia];
    view.rerender(<WalletProviders>chat</WalletProviders>);
    expect(walletKit.wallets?.evm).not.toBe(original.wallets?.evm);
    expect(walletKit.wallets?.evm && walletKit.wallets.evm.chains).toBe(
      navigation.chains,
    );
  });

  it("offers the connect page's rows, each opening Privy on its own method", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    const { WalletProviders } = await import("./wallet-providers");
    render(<WalletProviders>chat</WalletProviders>);
    await screen.findByRole("button", { name: "more" });
    expect(walletKit.choices).toMatchObject([
      { label: "Continue with Google", provider: "privy", method: "google" },
      { label: "Continue with email", provider: "privy", method: "email" },
      { label: "More ways to sign in", provider: "privy", method: undefined },
    ]);
  });

  it("serves children on the server without mounting an auth SDK", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    const { renderToString } = await import("react-dom/server");
    const { WalletProviders } = await import("./wallet-providers");
    const html = renderToString(
      <WalletProviders>
        <span>chat</span>
      </WalletProviders>,
    );
    expect(html).toContain("chat");
    expect(html).not.toContain("wallet-provider-root");
    expect(walletKit.auth).toBeUndefined();
    expect(walletKit.providerMounts).toBe(0);
  });

  it("keeps children mounted while the remembered provider is restored", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    createScopedStorage({
      backendUrl: window.location.origin,
      agentScope: "portal",
      principal: "privy-app",
    }).set("walletProvider", "privy");
    const { WalletProviders } = await import("./wallet-providers");
    render(
      <WalletProviders>
        <span>chat</span>
      </WalletProviders>,
    );
    expect(screen.getByText("chat")).toBeInTheDocument();
    await waitFor(() =>
      expect(walletKit.auth).toMatchObject({ provider: "privy" }),
    );
    expect(walletKit.providerMounts).toBe(1);
    expect(screen.getByText("chat")).toBeInTheDocument();
  });

  it("restores the selected provider after remount without opening login again", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    const { WalletProviders } = await import("./wallet-providers");
    const view = render(<WalletProviders>chat</WalletProviders>);
    fireEvent.click(screen.getByRole("button", { name: "more" }));
    await waitFor(() =>
      expect(walletKit.auth).toMatchObject({ provider: "privy" }),
    );
    expect(
      createScopedStorage({
        backendUrl: window.location.origin,
        agentScope: "portal",
        principal: "privy-app",
      }).get("walletProvider"),
    ).toBe("privy");
    expect(window.localStorage.getItem("aomi:wallet-provider")).toBeNull();
    view.unmount();
    walletKit.providerMounts = 0;
    render(<WalletProviders>chat</WalletProviders>);
    await waitFor(() =>
      expect(walletKit.auth).toMatchObject({ provider: "privy" }),
    );
    expect(walletKit.providerMounts).toBe(1);
  });

  it("restores only the current agent's choice when changing agents", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    const { WalletProviders } = await import("./wallet-providers");
    const view = render(<WalletProviders>chat</WalletProviders>);
    fireEvent.click(screen.getByRole("button", { name: "more" }));
    await waitFor(() => expect(walletKit.auth).toEqual({ provider: "privy" }));
    navigation.search = "agent=other";
    view.rerender(<WalletProviders>chat</WalletProviders>);
    expect(walletKit.auth).toBe(false);
    navigation.search = "";
    view.rerender(<WalletProviders>chat</WalletProviders>);
    expect(walletKit.auth).toEqual({ provider: "privy" });
  });

  it("keeps Privy idle until selected and leaves its login methods under SDK authority", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    const { WalletProviders } = await import("./wallet-providers");

    const view = render(
      <WalletProviders>
        <span>child</span>
      </WalletProviders>,
    );

    expect(walletKit.auth).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "more" }));
    await waitFor(() => expect(walletKit.auth).toEqual({ provider: "privy" }));
    expect(view.getAllByTestId("wallet-provider-root")).toHaveLength(1);
  });

  it("ignores a previous app's provider preference", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "different-app");
    createScopedStorage({
      backendUrl: window.location.origin,
      agentScope: "portal",
      principal: "privy-app",
    }).set("walletProvider", "privy");
    const { WalletProviders } = await import("./wallet-providers");
    render(<WalletProviders>chat</WalletProviders>);
    await screen.findByRole("button", { name: "more" });
    expect(walletKit.auth).toBe(false);
  });

  it("ignores a remembered provider that no longer exists", async () => {
    vi.stubEnv("NEXT_PUBLIC_PRIVY_APP_ID", "privy-app");
    createScopedStorage({
      backendUrl: window.location.origin,
      agentScope: "portal",
      principal: "privy-app",
    }).set("walletProvider", "retired");
    const { WalletProviders } = await import("./wallet-providers");
    render(<WalletProviders>chat</WalletProviders>);
    await screen.findByRole("button", { name: "more" });
    expect(walletKit.auth).toBe(false);
  });
});
