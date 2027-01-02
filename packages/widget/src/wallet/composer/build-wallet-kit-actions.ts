"use client";

import type { AomiAccount, AomiWalletKit } from "@/wallet/types";
import type { WalletRegistryStore } from "@/wallet/registry/store";
import type { AuthRuntime, ExecutionRuntime } from "./types";
import type { EvmWalletRuntime } from "@/wallet/runtime/evm/wallet-runtime";
import type { SvmWalletRuntime, SvmIdentity } from "./types";
import { toRegistryFamily } from "@/wallet/wallet-utils";

type BuildWalletKitActionsParams = {
  selectAgentEvmNetwork?: (chainId: number) => void;
  selectAgentSvmNetwork?: (networkId: string | number) => void;
  accounts: readonly AomiAccount[];
  auth: AuthRuntime;
  evm: EvmWalletRuntime;
  svm?: SvmWalletRuntime;
  execution: ExecutionRuntime;
  registryStore: WalletRegistryStore;
  evmAddress?: string;
  registryEvmConnected: boolean;
  svmIdentity?: SvmIdentity;
};

type WalletKitActions = Pick<
  AomiWalletKit,
  | "selectAccount"
  | "connectEvmWallet"
  | "connectSocial"
  | "connectSolanaWallet"
  | "connect"
  | "disconnect"
  | "openAccountUI"
  | "switchChain"
  | "selectNetwork"
>;

export function buildWalletKitActions({
  selectAgentEvmNetwork,
  selectAgentSvmNetwork,
  accounts,
  auth,
  evm,
  svm,
  execution,
  registryStore,
  evmAddress,
  registryEvmConnected,
  svmIdentity,
}: BuildWalletKitActionsParams) {
  const selectEvmNetwork = async (chainId: number) => {
    if (selectAgentEvmNetwork) return selectAgentEvmNetwork(chainId);
    // The execution runtime owns the signer-specific switch operation. This
    // lets embedded wallets (which deliberately have no wagmi connector) use
    // their provider switcher while ordinary wagmi wallets keep using wagmi.
    if (
      evm.activeEvmConnection &&
      evm.activeEvmConnection.chainId !== chainId &&
      execution.evm.switchChainAsync
    ) {
      const connector = execution.evm.activeConnector;
      await execution.evm.switchChainAsync({
        chainId,
        ...(connector ? { connector } : {}),
      });
    }
    // Persist only after the wallet switch succeeds, so a rejected switch
    // cannot briefly make the UI claim a chain the signer is not on.
    await evm.selectNetwork(chainId);
  };

  return {
    selectAccount: async (
      id: string,
      options?: Parameters<EvmWalletRuntime["selectAccount"]>[1],
    ) => {
      const target = accounts.find(
        (account) =>
          account.id === id ||
          (account.family === "evm" && account.connectorIds?.includes(id)),
      );
      if (!target) {
        throw new Error(`Unknown account: ${id}`);
      }
      if (target.family === "evm") {
        if (options) await evm.selectAccount(id, options);
        else await evm.selectAccount(id);
        return;
      }
      await svm?.selectAccount(id);
    },
    connectEvmWallet: evm.connect,
    connectSocial: async (id: string, method?: string) => {
      if (!auth.login || id !== auth.provider)
        throw new Error("Wallet provider sign-in is not ready.");
      if (method) await auth.login(`social-login:${id}`, method);
      else await auth.login(`social-login:${id}`);
    },
    connectSolanaWallet: svm
      ? async (walletName: string) => {
          await svm.connect(walletName);
        }
      : undefined,
    connect: async (options) => {
      const requestedFamily = toRegistryFamily(options?.family);
      if (requestedFamily === "svm" && svm) {
        await svm.connect();
        return;
      }
      if (requestedFamily === "evm" && (evmAddress || registryEvmConnected)) {
        return;
      }
      await auth.login?.("auth-modal");
    },
    disconnect: async (options) => {
      if (options?.accountId) {
        const target = accounts.find((a) => a.id === options.accountId);
        if (
          options.providerSignOut &&
          (!target ||
            target.provider !== auth.provider ||
            (target.walletKind !== "embedded" &&
              target.walletKind !== "smart_account"))
        ) {
          throw new Error(
            "The selected account does not belong to this provider.",
          );
        }
        if (target?.family === "evm") {
          await evm.disconnect(target.id);
        }
        if (target?.family === "svm") {
          await svm?.disconnect(target.id);
        }
        if (target && options.providerSignOut) {
          auth.startFlow?.("provider-logout");
          await auth.logout?.();
        }
        return;
      }

      const requestedFamily = options?.family ?? "all";
      const registryFamily =
        requestedFamily === "all" ? "all" : toRegistryFamily(requestedFamily);
      const wantsAll = requestedFamily === "all";
      auth.startFlow?.(wantsAll ? "provider-logout" : "family-disconnect");
      if (wantsAll) {
        registryStore.dispatch({
          type: "user/disconnect-family",
          family: "all",
          now: Date.now(),
        });
        await auth.logout?.();
        return;
      }
      if (registryFamily === "evm") {
        await evm.disconnect();
        return;
      }
      await svm?.disconnect();
    },
    openAccountUI: async (options) => {
      const requestedFamily = toRegistryFamily(options?.family);
      if (requestedFamily === "svm" && svm && !svmIdentity?.address) {
        await svm.connect();
        return;
      }
      await auth.openAccountUI?.("account-modal", "ACCOUNT_MAIN");
    },
    switchChain:
      selectAgentEvmNetwork || execution.evm.switchChainAsync
        ? selectEvmNetwork
        : undefined,
    selectNetwork: async (target) => {
      if (target.family === "evm") {
        await selectEvmNetwork(target.chainId);
        return;
      }
      await (selectAgentSvmNetwork ?? svm?.selectNetwork)?.(target.networkId);
    },
  } satisfies WalletKitActions;
}
