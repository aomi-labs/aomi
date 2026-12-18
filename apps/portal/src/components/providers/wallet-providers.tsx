import {
  type ReactNode,
  useEffect,
  useCallback,
  useMemo,
  useState,
} from "react";
import { createScopedStorage, DEFAULT_EVM_CHAINS } from "@aomi-labs/client";
import { ExtUserProvider } from "@aomi-labs/react";
import { OAuthAccount } from "@/features/oauth/oauth-account";
import { usePathname, useSearchParams } from "@/lib/navigation";
import { baseSepolia } from "wagmi/chains";
import {
  AomiWalletKitProvider,
  parseRpcOverrides,
  useFullTestnet,
  WalletSignInOptionsContext,
} from "@aomi-labs/widget/host-composition";
import {
  E2EWalletProvider,
  useE2EWalletSeed,
} from "@/components/providers/e2e-wallet-provider";
type SignInProvider = "privy" | "para";

const paraApiKey = process.env.NEXT_PUBLIC_PARA_API_KEY?.trim() ?? "";
const paraEnvironmentSetting =
  process.env.NEXT_PUBLIC_PARA_ENVIRONMENT?.trim() ?? "";
const paraEnvironment: "PROD" | "BETA" =
  paraEnvironmentSetting === "PROD" ? "PROD" : "BETA";
const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() ?? "";

const walletConnectProjectId = process.env.NEXT_PUBLIC_PROJECT_ID?.trim() || "";

const fullTestnet =
  process.env.NEXT_PUBLIC_USE_FULL_TESTNET === "true"
    ? {
        rpcMap: parseRpcOverrides(
          process.env.NEXT_PUBLIC_FULL_TESTNET_RPC_MAP ?? "",
        ),
      }
    : undefined;

export const networks = [...DEFAULT_EVM_CHAINS, baseSepolia] as const;

const solanaNetworks = [
  {
    id: "solana-devnet",
    label: "Solana Devnet",
    cluster: "solana:devnet",
    rpcHttpUrl:
      process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC_URL ??
      "https://api.devnet.solana.com",
    rpcWsUrl: process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC_WS_URL,
  },
  {
    id: "solana-mainnet",
    label: "Solana",
    cluster: "solana:mainnet",
    rpcHttpUrl:
      process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL ??
      // The official public endpoint rejects localhost browser origins with
      // HTTP 403. Keep the zero-config portal fallback browser-compatible so
      // wallet approval can refresh and broadcast the signed transaction.
      "https://solana-rpc.publicnode.com",
    rpcWsUrl: process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_WS_URL,
    isDefault: true,
  },
  {
    id: "solana-testnet",
    label: "Solana Testnet",
    cluster: "solana:testnet",
    rpcHttpUrl:
      process.env.NEXT_PUBLIC_SOLANA_TESTNET_RPC_URL ??
      "https://api.testnet.solana.com",
    rpcWsUrl: process.env.NEXT_PUBLIC_SOLANA_TESTNET_RPC_WS_URL,
  },
] as const;

type Props = {
  children: ReactNode;
  cookies?: string | null;
};

type BrowserAuthOrigin = {
  authDomain: string;
  authUri: string;
};

function getBrowserAuthOrigin(): BrowserAuthOrigin | null {
  if (typeof window === "undefined") return null;
  return {
    authDomain: window.location.host,
    authUri: window.location.origin,
  };
}

export function WalletProviders({ children }: Props) {
  const path = usePathname();
  const params = useSearchParams();
  if (path === "/oauth/authorize" || path === "/oauth/consent") {
    const query = params.toString();
    return (
      <Connector
        key={path + "?" + (params.get("aomi_login") ?? query)}
        path={path}
        query={query}
      >
        {children}
      </Connector>
    );
  }
  return <SigningProviders>{children}</SigningProviders>;
}

function Connector({
  path,
  query,
  children,
}: Props & { path: string; query: string }) {
  const [wallets, setWallets] = useState(false);
  // Privy removes its callback codes with replaceState as the SDK settles.
  const [originalQuery] = useState(query);
  if (wallets)
    return (
      <SigningProviders onBack={() => setWallets(false)}>
        {children}
      </SigningProviders>
    );
  return (
    <ExtUserProvider>
      <OAuthAccount
        appId={privyAppId}
        path={path}
        query={originalQuery}
        openWallets={() => setWallets(true)}
      >
        {children}
      </OAuthAccount>
    </ExtUserProvider>
  );
}

function SigningProviders({
  children,
  onBack,
}: Props & { onBack?: () => void }) {
  const e2eWallet = useE2EWalletSeed();
  const searchParams = useSearchParams();
  const agent = searchParams.get("agent") ?? "portal";
  const preferenceStorage = useMemo(
    () =>
      createScopedStorage({
        backendUrl:
          typeof window === "undefined" ? "/" : window.location.origin,
        agentScope: agent,
      }),
    [agent],
  );
  const [signInProvider, setSignInProvider] = useState<SignInProvider | null>(
    null,
  );
  const [providerRestored, setProviderRestored] = useState(false);
  useEffect(() => {
    if (onBack) {
      setProviderRestored(true);
      return;
    }
    try {
      const provider = preferenceStorage.migrate(
        "walletProvider",
        "aomi:wallet-provider",
      );
      if (
        (provider === "para" && paraApiKey) ||
        (provider === "privy" && privyAppId)
      ) {
        setSignInProvider(provider);
      }
    } catch {
      // Storage can be disabled; provider selection still works for this visit.
    } finally {
      setProviderRestored(true);
    }
  }, [preferenceStorage, onBack]);
  const chooseProvider = useCallback(
    async (provider: SignInProvider) => {
      try {
        preferenceStorage.set("walletProvider", provider);
      } catch {
        // Remembering a UI preference is optional, never an authentication grant.
      }
      setSignInProvider(provider);
    },
    [preferenceStorage],
  );
  const signInOptions = useMemo(() => {
    const providers: SignInProvider[] = [];
    if (privyAppId && !onBack) providers.push("privy");
    if (paraApiKey) providers.push("para");
    const options = providers.map((provider) => ({
      id: provider,
      label: provider === "privy" ? "Privy" : "Para",
      description:
        provider === "privy"
          ? "Choose a sign-in method"
          : "Recover your Para account",
      family: "multichain" as const,
      kind: "social" as const,
      status: "available" as const,
      // Only records the choice: the wallet kit opens the provider's login.
      connect: () => chooseProvider(provider),
    }));
    return onBack
      ? [
          ...options,
          {
            id: "back",
            label: "Other sign-in methods",
            family: "multichain" as const,
            kind: "social" as const,
            status: "available" as const,
            connect: async () => onBack(),
          },
        ]
      : options;
  }, [chooseProvider, onBack]);
  const [browserAuthOrigin, setBrowserAuthOrigin] =
    useState<BrowserAuthOrigin | null>(() => getBrowserAuthOrigin());
  useEffect(() => {
    const origin = getBrowserAuthOrigin();
    setBrowserAuthOrigin((previous) =>
      previous?.authDomain === origin?.authDomain &&
      previous?.authUri === origin?.authUri
        ? previous
        : origin,
    );
  }, []);
  // Keeps the real chain ids (1, 8453, ...) and swaps only the RPC url, so the
  // UI still reads "Ethereum · Mainnet" while transactions hit a local fork.
  // Inert unless NEXT_PUBLIC_USE_FULL_TESTNET=true and the RPC map parses.
  const { routedChains } = useFullTestnet(networks, fullTestnet);
  const account = useMemo(
    () => ({ mode: "aomi-backend" as const, ...browserAuthOrigin }),
    [browserAuthOrigin],
  );
  const evmWallets = useMemo(
    () =>
      typeof window !== "undefined" && walletConnectProjectId
        ? (["metamask", "rabby", "coinbase", "walletconnect"] as const)
        : (["metamask", "rabby", "coinbase"] as const),
    [],
  );
  const auth = useMemo(
    () =>
      signInProvider
        ? signInProvider === "privy"
          ? ({ provider: "privy" } as const)
          : ({ provider: "para", methods: ["email", "google"] } as const)
        : false,
    [signInProvider],
  );
  const providers = useMemo(
    () =>
      ({
        para: paraApiKey
          ? {
              appName: "Aomi Labs",
              appDescription: "Aomi portal testing",
              apiKey: paraApiKey,
              environment: paraEnvironment,
            }
          : false,
        privy: privyAppId ? { appId: privyAppId, appName: "Aomi Labs" } : false,
      }) as const,
    [],
  );
  // Route updates must not recreate the provider's Wagmi configuration and
  // discard the currently connected signer. Actual chain routing stays reactive.
  const wallets = useMemo(
    () => ({
      evm: {
        chains: routedChains,
        appName: "Aomi Labs",
        wallets: evmWallets,
        walletConnectProjectId,
      },
      solana: { networks: solanaNetworks, preferDirectSend: true },
    }),
    [routedChains, evmWallets],
  );

  if (e2eWallet) {
    return (
      <E2EWalletProvider
        seed={e2eWallet}
        networks={routedChains}
        solanaNetworks={solanaNetworks}
      >
        {children}
      </E2EWalletProvider>
    );
  }

  const providerTree = (
    <WalletSignInOptionsContext.Provider
      value={!providerRestored ? [] : signInOptions}
    >
      <AomiWalletKitProvider
        fullTestnet={fullTestnet}
        initializing={!providerRestored}
        auth={auth}
        account={account}
        providers={providers}
        wallets={wallets}
      >
        {children}
      </AomiWalletKitProvider>
    </WalletSignInOptionsContext.Provider>
  );
  return <ExtUserProvider>{providerTree}</ExtUserProvider>;
}
