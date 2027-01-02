"use client";

import {
  toViemSignTypedDataArgs,
  type WalletEip712Payload,
} from "@aomi-labs/client";
import { useWidgetStorage } from "@/lib/widget-storage";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { getTypesForEIP712Domain, type Chain, type Hex } from "viem";
import { AomiWalletKitComposer } from "@/wallet/composer/aomi-wallet-kit-composer";
import type { AuthRuntime, ExecutionRuntime } from "@/wallet/composer/types";
import { useResolvedAccountRuntime } from "@/wallet/account/use-resolved-account-runtime";
import { buildEvmExecutionRuntime } from "@/wallet/execution/execution-runtime";
import { useAomiWalletNetworkPreferences } from "@/wallet/network-preferences";
import { useEvmWalletRuntime } from "@/wallet/runtime/evm/wallet-runtime";
import {
  useMergedSvmWallet,
  useSafeSvmWallet,
  useSvmWalletRuntime,
  type SafeSvmWalletState,
} from "@/wallet/runtime/svm/wallet-runtime";
import type { AomiAccount } from "@/wallet/types";
import type { AccountConfig, ExecutionConfig } from "@/wallet/config/types";
import {
  inferPrivyAuthMethod,
  inferPrivyPrimaryLabel,
  pickPrivyEmbeddedEvmWallet,
  pickPrivyEmbeddedEvmUserWallet,
  privyLoginMethodsToOptions,
  type PrivyAccessTokenHook,
} from "./privy-auth";
import { privyCredential } from "./privy-login";
import { usePrivyMethodLogin } from "./privy-method-login";
import { privySdk } from "./privy-sdk";
import type { PrivyClientConfig } from "@privy-io/react-auth";
import { buildPrivySvmWalletState } from "./privy-svm";
import { sendPrivySmartWalletTransaction } from "./privy-execution";
import {
  sendPrivyEmbeddedTransaction,
  signPrivyEmbeddedTransaction,
  switchPrivyEmbeddedChain,
  type PrivyEmbeddedEvmWallet,
} from "./privy-embedded-execution";
import { useEmbeddedSessionSource } from "@/wallet/providers/sources/embedded-session-source";

// A retained callback must lose authority on detach, a wallet change or logout.
function useSignerGuard(address: string | undefined) {
  const selection = useMemo(() => ({ active: Boolean(address) }), [address]);
  useLayoutEffect(() => {
    selection.active = Boolean(address);
    return () => {
      selection.active = false;
    };
  }, [address, selection]);
  return useCallback(() => {
    if (!selection.active) throw new Error("Provider signer changed");
  }, [selection]);
}

export type AomiPrivyAdapterProviderProps = {
  appId?: string;
  children: ReactNode;
  supportedChains: readonly Chain[];
  loginMethods?: PrivyClientConfig["loginMethods"];
  execution?: ExecutionConfig;
  account?: AccountConfig;
  preferDirectSend?: boolean;
  externalSvmWallet?: SafeSvmWalletState;
};

export function AomiPrivyAdapterProvider(props: AomiPrivyAdapterProviderProps) {
  const privy = privySdk().auth.usePrivy();
  // One registry per application and subject.
  // Never reuse a previous user's selection, disconnects, or pending updates.
  const scope = JSON.stringify([
    "privy",
    props.appId,
    privy.authenticated ? privy.user?.id : null,
  ]);
  const methodLogin = usePrivyMethodLogin(privy);
  return (
    <>
      <PrivySession
        key={scope}
        {...props}
        scope={scope}
        privy={privy}
        methodLogin={methodLogin}
      />
      {methodLogin.element}
    </>
  );
}

function PrivySession({
  scope,
  appId,
  privy,
  methodLogin,
  children,
  supportedChains,
  loginMethods,
  execution,
  account,
  preferDirectSend = true,
  externalSvmWallet,
}: AomiPrivyAdapterProviderProps & {
  scope: string;
  privy: PrivyAccessTokenHook;
  methodLogin: ReturnType<typeof usePrivyMethodLogin>;
}) {
  const storage = useWidgetStorage();
  const live = useRef(true);
  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const sdk = privySdk();
  const { identityToken } = sdk.auth.useIdentityToken();
  const { isOpen: privyModalOpen } = sdk.auth.useModalStatus();
  const { client: smartWalletClient, getClientForChain } =
    sdk.smartWallets.useSmartWallets();
  const { wallets: solanaWallets, ready: solanaWalletsReady } =
    sdk.solana.useSolanaWallets();
  const { wallets: connectedWallets, ready: connectedWalletsReady } =
    sdk.auth.useWallets();
  const { signTransaction: signPrivyTransaction } =
    sdk.auth.useSignTransaction();
  const svmSigner = sdk.solana.useSignTransaction();
  const contextSvmWallet = useSafeSvmWallet();
  const [activeSolanaAddress, setActiveSolanaAddress] = useState<
    string | null | undefined
  >();
  const {
    selectedEvmChainId,
    selectedSolanaNetwork,
    setSelectedEvmChainId,
    setSelectedSolanaNetworkId,
    supportedSolanaNetworks,
  } = useAomiWalletNetworkPreferences();
  const evmRuntime = useEvmWalletRuntime({
    configuredChains: supportedChains,
    selectedEvmChainId,
    setSelectedEvmChainId,
    storageKey: storage.withPrincipal(scope).key("providerWalletRegistry"),
  });
  const startPrivyAuthFlow = useCallback(
    (reason: string) => {
      evmRuntime.registryStore.dispatch({
        type: "provider/auth-flow-started",
        reason,
        now: Date.now(),
      });
    },
    [evmRuntime.registryStore],
  );
  const smartAddress =
    smartWalletClient?.account?.address?.toLowerCase() ===
    privy.user?.smartWallet?.address?.toLowerCase()
      ? (smartWalletClient?.account?.address as Hex | undefined)
      : undefined;
  const authenticated =
    privy.ready && privy.authenticated && Boolean(privy.user?.id);
  const embeddedEvmUserWallet = pickPrivyEmbeddedEvmUserWallet(privy.user);
  const embeddedEvmWallet =
    authenticated && embeddedEvmUserWallet && connectedWalletsReady
      ? pickPrivyEmbeddedEvmWallet(
          connectedWallets,
          embeddedEvmUserWallet.address,
        )
      : undefined;
  // Never swap the expected EOA for a smart account while it hydrates.
  const embeddedEvmAddress = embeddedEvmUserWallet?.address as Hex | undefined;
  const sessionEvmAddress = embeddedEvmAddress ?? smartAddress ?? null;
  const sessionReady = authenticated && Boolean(sessionEvmAddress);
  const linkedSolanaWallets = useMemo(
    () =>
      solanaWallets.filter(
        (wallet) =>
          wallet.linked &&
          !wallet.imported &&
          (wallet.walletClientType === "privy" ||
            wallet.walletClientType === "privy-v2"),
      ),
    [solanaWallets],
  );
  const selectedSolanaAddress =
    activeSolanaAddress === undefined && linkedSolanaWallets.length === 1
      ? linkedSolanaWallets[0]?.address
      : activeSolanaAddress;
  const activeSolanaWallet =
    authenticated && solanaWalletsReady
      ? linkedSolanaWallets.find(
          (wallet) => wallet.address === selectedSolanaAddress,
        )
      : undefined;
  const requireSolanaSigner = useSignerGuard(activeSolanaWallet?.address);
  const solanaRpcUrl = selectedSolanaNetwork?.rpcHttpUrl;
  // Privy's hook returns a new object every render; reading it through a ref
  // keeps the wallet (and every commit check built on it) stable.
  const svmSignerRef = useRef(svmSigner);
  svmSignerRef.current = svmSigner;
  const hasSvmSigner = Boolean(svmSigner);
  const signWithPrivy = useMemo(
    () =>
      hasSvmSigner && solanaRpcUrl
        ? async (transaction: unknown, address: string) => {
            const signer = svmSignerRef.current;
            if (!signer) throw new Error("Privy Solana signing is unavailable");
            const { Connection } = await import("@solana/web3.js");
            requireSolanaSigner();
            return signer.signTransaction({
              transaction: transaction as never,
              connection: new Connection(solanaRpcUrl, "confirmed"),
              address,
            });
          }
        : undefined,
    [hasSvmSigner, requireSolanaSigner, solanaRpcUrl],
  );
  const privySvmWallet = useMemo(
    () =>
      buildPrivySvmWalletState({
        wallet: activeSolanaWallet,
        wallets: authenticated && solanaWalletsReady ? linkedSolanaWallets : [],
        requireSigner: requireSolanaSigner,
        setActiveAddress: setActiveSolanaAddress,
        signWithPrivy,
      }),
    [
      activeSolanaWallet,
      authenticated,
      signWithPrivy,
      linkedSolanaWallets,
      requireSolanaSigner,
      solanaWalletsReady,
    ],
  );
  const svmWallet = useMergedSvmWallet(
    externalSvmWallet ?? contextSvmWallet,
    privySvmWallet,
  );

  useEffect(() => {
    // Pin the sole initial wallet. If it disappears we must await a new choice.
    if (activeSolanaAddress === undefined && activeSolanaWallet) {
      setActiveSolanaAddress(activeSolanaWallet.address);
    }
  }, [activeSolanaAddress, activeSolanaWallet]);

  useEmbeddedSessionSource(evmRuntime.registryStore, {
    up: sessionReady,
    providerId: "privy",
    uid: "privy-smart-session",
    stableId: "privy",
    walletName: embeddedEvmAddress ? "Privy Wallet" : "Privy Smart Wallet",
    embeddedEvmAddress: sessionEvmAddress,
    chainId: selectedEvmChainId,
  });

  const authMethod = inferPrivyAuthMethod(privy.user);
  const primaryLabel = inferPrivyPrimaryLabel(privy.user);
  const authRuntime = useMemo<AuthRuntime>(
    () => ({
      provider: "privy",
      instanceId: appId,
      sessionProvider: "privy",
      embeddedProvider: "privy",
      providerLabel: "Privy",
      status:
        !privy.ready || methodLogin.finishing
          ? "booting"
          : privy.authenticated
            ? "authenticated"
            : "unauthenticated",
      subject: privy.user?.id,
      primaryLabel,
      authMethod,
      authValue: primaryLabel,
      methods: privyLoginMethodsToOptions(loginMethods),
      canOpenModal: Boolean(privy.ready && privy.login),
      modalOpen: privyModalOpen,
      error: methodLogin.error,
      clearError: methodLogin.clearError,
      lateWallets: Boolean(
        privy.user && methodLogin.lateWallets === privy.user.id,
      ),
      startFlow: startPrivyAuthFlow,
      // Privy ignores login() until it is ready; the caller gets an error instead.
      login: privy.ready
        ? async (reason = "provider-auth-modal", method) => {
            if (!live.current) throw new Error("Provider session changed");
            evmRuntime.registryStore.dispatch({
              type: "user/provider-reconnect-requested",
              now: Date.now(),
            });
            startPrivyAuthFlow(reason);
            // Privy ignores a second login; the account exchange resumes it.
            if (
              !privy.authenticated &&
              (method === "google" || method === "email")
            )
              methodLogin.start(method);
            else await privy.login();
          }
        : undefined,
      logout: async () => {
        if (live.current) await privy.logout();
      },
      getCredential:
        identityToken || privy.getAccessToken
          ? async () => {
              if (!live.current || !authenticated) return null;
              const credential = await privyCredential(
                identityToken,
                privy.getAccessToken,
              );
              return live.current ? credential : null;
            }
          : undefined,
    }),
    [
      appId,
      authenticated,
      authMethod,
      identityToken,
      loginMethods,
      methodLogin.clearError,
      methodLogin.error,
      methodLogin.finishing,
      methodLogin.lateWallets,
      methodLogin.start,
      primaryLabel,
      privy.authenticated,
      privy.getAccessToken,
      privy.login,
      privy.logout,
      privy.ready,
      privy.user?.id,
      privyModalOpen,
      evmRuntime.registryStore,
      startPrivyAuthFlow,
    ],
  );

  const transformPrivyAccounts = useCallback(
    (accounts: AomiAccount[]) =>
      accounts.map((account) => {
        if (
          !privy.authenticated ||
          account.provider !== "privy" ||
          (account.walletKind !== "embedded" &&
            account.walletKind !== "smart_account")
        ) {
          return account;
        }
        return {
          ...account,
          linkedVia: account.linkedVia ?? "privy",
          actions: [{ kind: "signout" as const, label: "Sign out" }],
        };
      }),
    [privy.authenticated],
  );

  // Which key actually signs and sends for EVM, decided once so signing and
  // execution can never disagree about the address.
  //
  // An external wallet (MetaMask, Rabby, WalletConnect) wins when one is
  // connected: it owns both lanes through wagmi, so we add no overrides. Then
  // the embedded EOA, which is also the address the kit publishes as the
  // user's identity (`sessionEvmAddress` above) and therefore the address the
  // backend quotes against. The client smart account is last: it only becomes
  // the signer when there is no embedded EOA to be the identity, so a swap
  // priced for the EOA can never be sent from the smart account.
  const externalSignerActive = evmRuntime.shouldUseExternalSigner;
  const { providerSessionDetached, droppedAddresses } =
    evmRuntime.registryState.intents;
  const sessionSignerActive =
    authenticated &&
    !externalSignerActive &&
    !providerSessionDetached &&
    sessionEvmAddress &&
    !droppedAddresses.includes(sessionEvmAddress.toLowerCase());
  const embeddedSigner = useMemo<{
    wallet: PrivyEmbeddedEvmWallet;
    owner: Hex;
  } | null>(
    () =>
      sessionSignerActive && embeddedEvmWallet && embeddedEvmAddress
        ? { wallet: embeddedEvmWallet, owner: embeddedEvmAddress }
        : null,
    [embeddedEvmAddress, embeddedEvmWallet, sessionSignerActive],
  );
  const smartWalletSigner =
    sessionSignerActive &&
    !embeddedEvmAddress &&
    smartWalletClient &&
    execution?.aa !== "off"
      ? smartWalletClient
      : null;

  const requireEvmSigner = useSignerGuard(
    embeddedSigner?.owner ?? smartWalletSigner?.account?.address,
  );
  const svmRuntime = useSvmWalletRuntime({
    preferDirectSend,
    registryStore: evmRuntime.registryStore,
    selectedNetwork: selectedSolanaNetwork,
    supportedNetworks: supportedSolanaNetworks,
    setSelectedNetworkId: setSelectedSolanaNetworkId,
    wallet: svmWallet,
  });
  const executionRuntime = useMemo<ExecutionRuntime>(
    () => ({
      providerSettled: (family, provider) =>
        provider === "privy" &&
        privy.ready &&
        (family === "evm" ? connectedWalletsReady : solanaWalletsReady),
      canSelectFor: (family, address) => {
        if (!live.current || family !== "evm" || !authenticated) {
          return false;
        }
        const target = address.toLowerCase();
        return Boolean(
          externalSignerActive &&
          embeddedEvmWallet?.address.toLowerCase() === target &&
          !evmRuntime.registryState.intents.providerSessionDetached &&
          !evmRuntime.registryState.intents.droppedAddresses.includes(target) &&
          typeof embeddedEvmWallet.getEthereumProvider === "function" &&
          typeof signPrivyTransaction === "function",
        );
      },
      canSignFor: (family, address) => {
        if (!live.current) return false;
        if (family === "svm") {
          return Boolean(
            svmWallet.connected &&
            svmWallet.publicKey === address &&
            svmWallet.signMessage &&
            svmWallet.signTransaction,
          );
        }
        const target = address.toLowerCase();
        if (
          (!externalSignerActive && providerSessionDetached) ||
          droppedAddresses.includes(target)
        ) {
          return false;
        }
        return Boolean(
          (embeddedSigner &&
            embeddedSigner.owner.toLowerCase() === target &&
            typeof embeddedSigner.wallet.getEthereumProvider === "function" &&
            typeof signPrivyTransaction === "function") ||
          (smartWalletSigner?.account?.address.toLowerCase() === target &&
            typeof smartWalletSigner.signTypedData === "function" &&
            typeof smartWalletSigner.sendTransaction === "function" &&
            execution?.aa !== "off") ||
          (externalSignerActive &&
            evmRuntime.activeEvmConnection?.address.toLowerCase() === target &&
            evmRuntime.signTypedDataAsync &&
            evmRuntime.sendTransactionAsync),
        );
      },
      evm: buildEvmExecutionRuntime(evmRuntime, {
        // The embedded EOA has no wagmi connector, so the shared sign-only
        // path finds no wallet client for it and rejects the commit.
        signEvmTransaction: embeddedSigner
          ? async (payload) => {
              requireEvmSigner();
              return signPrivyEmbeddedTransaction({
                walletAddress: embeddedSigner.owner,
                signTransaction: signPrivyTransaction,
                payload,
              });
            }
          : undefined,
        signMessage: embeddedSigner
          ? async (payload: WalletEip712Payload) => {
              requireEvmSigner();
              const owner = payload.signer ?? embeddedSigner.owner;
              if (owner.toLowerCase() !== embeddedSigner.owner.toLowerCase()) {
                throw new Error(
                  "The active Privy EOA is not the requested signer",
                );
              }
              if (!payload.non_typed_data) {
                throw new Error("Missing non_typed_data payload");
              }
              const provider =
                await embeddedSigner.wallet.getEthereumProvider();
              requireEvmSigner();
              const signature = await provider.request({
                method: "personal_sign",
                params: [payload.non_typed_data, owner],
              });
              if (typeof signature !== "string") {
                throw new Error("Privy returned an invalid signature");
              }
              return { signature };
            }
          : undefined,
        // The embedded EOA deliberately sets no `sendTransaction`: leaving it
        // unset lets `buildEvmExecutionRuntime` wrap the primitives below in
        // the shared executor, which handles chain selection, sequential
        // batches, nonce-safe ordering and partial-batch reporting.
        sendTransaction:
          smartWalletSigner && execution?.aa !== "off"
            ? async (payload) =>
                sendPrivySmartWalletTransaction({
                  payload,
                  requireSigner: requireEvmSigner,
                  getClientForChain,
                  wagmiChainId: evmRuntime.activeEvmConnection?.chainId,
                  smartAddress,
                })
            : undefined,
        ...(embeddedSigner
          ? {
              sendTransactionAsync: async (args: {
                chainId?: number;
                to: Hex;
                value?: bigint;
                data?: Hex;
              }) => {
                // wagmi types both as optional; the shared executor always
                // resolves a chain before it calls this.
                if (args.chainId === undefined) {
                  throw new Error(
                    "Privy embedded sends require a resolved chain id",
                  );
                }
                return sendPrivyEmbeddedTransaction({
                  wallet: embeddedSigner.wallet,
                  requireSigner: requireEvmSigner,
                  owner: embeddedSigner.owner,
                  chainId: args.chainId,
                  to: args.to,
                  value: args.value ?? BigInt(0),
                  data: args.data,
                });
              },
              switchChainAsync: async ({ chainId }: { chainId: number }) => {
                requireEvmSigner();
                return switchPrivyEmbeddedChain(embeddedSigner.wallet, chainId);
              },
              // No EIP-5792 on the embedded EOA, so batches go out as
              // sequential sends rather than a `sendCalls` the wallet would
              // reject.
              sendCallsSyncAsync: undefined,
              capabilities: undefined,
            }
          : {}),
        signTypedData: embeddedSigner
          ? async (payload: WalletEip712Payload) => {
              requireEvmSigner();
              const owner = payload.signer ?? embeddedSigner.owner;
              if (owner.toLowerCase() !== embeddedSigner.owner.toLowerCase()) {
                throw new Error(
                  "The active Privy EOA is not the requested signer",
                );
              }
              const args = toViemSignTypedDataArgs(payload);
              if (!args) throw new Error("Missing typed_data payload");
              const provider =
                await embeddedSigner.wallet.getEthereumProvider();
              requireEvmSigner();
              const signature = await provider.request({
                method: "eth_signTypedData_v4",
                // uint256 fields arrive as bigints; JSON carries them as decimal strings.
                params: [
                  owner,
                  JSON.stringify(
                    {
                      ...args,
                      // Without this Privy orders the domain type by the domain's
                      // keys. The backend hashes the present fields in EIP-712
                      // order whatever the payload declares, so derive the same.
                      types: {
                        ...args.types,
                        EIP712Domain: getTypesForEIP712Domain({
                          domain: args.domain,
                        }),
                      },
                    },
                    (_key, value: unknown) =>
                      typeof value === "bigint" ? value.toString() : value,
                  ),
                ],
              });
              if (typeof signature !== "string") {
                throw new Error("Privy returned an invalid signature");
              }
              return { signature };
            }
          : smartWalletSigner
            ? async (payload: WalletEip712Payload) => {
                requireEvmSigner();
                if (
                  payload.signer &&
                  payload.signer.toLowerCase() !== smartAddress?.toLowerCase()
                ) {
                  throw new Error(
                    "The active Privy smart account is not the requested signer",
                  );
                }
                const args = toViemSignTypedDataArgs(payload);
                if (!args) throw new Error("Missing typed_data payload");
                const signature = await smartWalletSigner.signTypedData(
                  args as never,
                );
                return { signature };
              }
            : undefined,
      }),
    }),
    [
      authenticated,
      embeddedSigner,
      embeddedEvmWallet,
      evmRuntime,
      execution,
      externalSignerActive,
      getClientForChain,
      connectedWalletsReady,
      privy.authenticated,
      privy.ready,
      signPrivyTransaction,
      requireEvmSigner,
      smartAddress,
      smartWalletSigner,
      solanaWalletsReady,
      svmWallet,
    ],
  );
  const accountRuntime = useResolvedAccountRuntime({
    account,
    auth: authRuntime,
    evm: evmRuntime,
    svm: svmRuntime,
  });

  const settled = Boolean(
    accountRuntime?.user || accountRuntime?.error || accountRuntime?.conflict,
  );
  useEffect(() => {
    if (authenticated && settled) methodLogin.settle();
  }, [authenticated, settled, methodLogin.finishing, methodLogin.settle]);

  return (
    <AomiWalletKitComposer
      auth={authRuntime}
      account={accountRuntime}
      evm={evmRuntime}
      svm={svmRuntime}
      execution={executionRuntime}
      transformAccounts={transformPrivyAccounts}
      supportedChains={supportedChains}
    >
      {children}
    </AomiWalletKitComposer>
  );
}
