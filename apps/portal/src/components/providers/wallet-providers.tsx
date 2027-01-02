import { SignInOptions } from "@/components/providers/sign-in-options";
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
} from "@aomi-labs/widget/host-composition";
import {
  E2EWalletProvider,
  useE2EWalletSeed,
} from "@/components/providers/e2e-wallet-provider";

const privyAppId = process.env.NEXT_PUBLIC_PRIVY_APP_ID?.trim() ?? "";

const PRIVY_AUTH = { provider: "privy" } as const;
const PROVIDERS = {
  privy: privyAppId ? { appId: privyAppId, appName: "Aomi Labs" } : false,
} as const;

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
        principal: privyAppId,
      }),
    [agent],
  );
  const [selection, setSelection] = useState<{
    agent: string;
    provider: keyof typeof PROVIDERS | null;
  }>();
  const providerRestored = selection?.agent === agent;
  const restorePreference = !onBack;
  useEffect(() => {
    const saved = restorePreference && preferenceStorage.get("walletProvider");
    setSelection({
      agent,
      provider: saved === "privy" && privyAppId ? saved : null,
    });
  }, [agent, preferenceStorage, restorePreference]);
  const choosePrivy = useCallback(async () => {
    preferenceStorage.set("walletProvider", "privy");
    setSelection({ agent, provider: "privy" });
  }, [agent, preferenceStorage]);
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

  const privy =
    providerRestored && privyAppId && !onBack ? choosePrivy : undefined;
  const providerTree = (
    <SignInOptions
      provider={privy && "privy"}
      google={privy}
      email={privy}
      more={privy}
      back={providerRestored ? onBack : undefined}
    >
      <AomiWalletKitProvider
        fullTestnet={fullTestnet}
        initializing={!providerRestored}
        agent={agent}
        auth={providerRestored && selection.provider === "privy" && PRIVY_AUTH}
        account={account}
        providers={PROVIDERS}
        wallets={wallets}
      >
        {children}
      </AomiWalletKitProvider>
    </SignInOptions>
  );
  return <ExtUserProvider>{providerTree}</ExtUserProvider>;
}
