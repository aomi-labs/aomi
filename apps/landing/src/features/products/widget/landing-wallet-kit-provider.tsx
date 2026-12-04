import { useEffect, useState, type ReactNode } from "react";
import { defineChain, type Chain } from "viem";
import {
  arc,
  arcTestnet,
  megaeth,
  monad,
  monadTestnet,
  robinhood,
} from "@aomi-labs/client";
import {
  AomiWalletKitProvider,
  isFullTestnet,
  useAomiWalletKit,
} from "@aomi-labs/widget/host-composition";
import {
  arbitrum,
  base,
  baseSepolia,
  linea,
  lineaSepolia,
  mainnet,
  optimism,
  polygon,
  sepolia,
} from "wagmi/chains";

const useAnvilForWallet = process.env.NEXT_PUBLIC_ANVIL_FOR_WALLET === "true";
const LOCALHOST_CHAIN_ID = 31337;

const walletConnectProjectId = process.env.NEXT_PUBLIC_PROJECT_ID;
const paraApiKey = process.env.NEXT_PUBLIC_PARA_API_KEY;
const paraEnvironment: "PROD" | "BETA" =
  process.env.NEXT_PUBLIC_PARA_ENVIRONMENT === "PROD" ? "PROD" : "BETA";

const localhost = defineChain({
  id: LOCALHOST_CHAIN_ID,
  name: "Localhost",
  nativeCurrency: {
    decimals: 18,
    name: "Ether",
    symbol: "ETH",
  },
  rpcUrls: {
    default: {
      http: ["http://127.0.0.1:8545"],
    },
  },
  blockExplorers: {
    default: {
      name: "Local",
      url: "http://127.0.0.1:8545",
    },
  },
});

const defaultNetworks = [
  mainnet,
  arbitrum,
  optimism,
  base,
  baseSepolia,
  polygon,
  sepolia,
  linea,
  lineaSepolia,
  monad,
  monadTestnet,
  robinhood,
  megaeth,
  arc,
  arcTestnet,
] as const;

const networks = (
  useAnvilForWallet ? [localhost, ...defaultNetworks] : [...defaultNetworks]
) as readonly [Chain, ...Chain[]];

const evmWallets = [
  "walletconnect",
  "metamask",
  "coinbase",
  "rainbow",
  "rabby",
] as const;

const enabledEvmWallets = walletConnectProjectId
  ? evmWallets
  : evmWallets.filter((wallet) => wallet !== "walletconnect");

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
      "https://api.mainnet-beta.solana.com",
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

function DevAnvilRpcHook() {
  const {
    identity: { address, chainId },
    switchChain,
  } = useAomiWalletKit();

  useEffect(() => {
    if (isFullTestnet() || !address || chainId === LOCALHOST_CHAIN_ID) return;

    void switchChain?.(LOCALHOST_CHAIN_ID).catch((error: unknown) => {
      console.error("[DevAnvilRpcHook] Failed to switch network:", error);
    });
  }, [address, chainId, switchChain]);

  return null;
}

export function LandingWalletKitProvider({
  children,
}: {
  children: ReactNode;
}) {
  // Mount the wallet stack after hydration. The wallet kit bridges wallet
  // state and actions to its children while Wagmi stays in the runtime island.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) {
    return null;
  }

  return (
    <AomiWalletKitProvider
      preset="wallets-only"
      auth={{ provider: "para", methods: ["google", "email", "wallet"] }}
      providers={{
        para: {
          apiKey: paraApiKey,
          environment: paraEnvironment,
          appName: "Aomi Labs",
          appDescription: "Interactive Aomi widget demo",
          appUrl:
            typeof window !== "undefined"
              ? window.location.origin
              : "https://aomi.dev",
        },
      }}
      execution={{
        aa: "optional",
      }}
      wallets={{
        evm: {
          chains: networks,
          wallets: enabledEvmWallets,
          walletConnectProjectId,
          appName: "Aomi Labs",
        },
        solana: {
          networks: solanaNetworks,
          preferDirectSend: true,
        },
      }}
    >
      {useAnvilForWallet ? <DevAnvilRpcHook /> : null}
      {children}
    </AomiWalletKitProvider>
  );
}
