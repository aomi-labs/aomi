"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AomiWalletKitContextProvider } from "@/wallet/context";
import type { AomiAccount, AomiWalletKit } from "@/wallet/types";
import { EVM_IDENTITY_GRACE_MS } from "@/wallet/registry/types";
import { walletDebug } from "@/wallet/wallet-debug";
import { DISABLED_ACCOUNT_RUNTIME } from "@/wallet/account/disabled-runtime";
import { buildWalletKitAccounts } from "@/wallet/accounts";
import { buildWalletKitIdentity } from "./build-identity";
import { buildWalletKitActions } from "./build-wallet-kit-actions";
import type { AomiWalletKitComposerProps } from "./types";
import {
  agentFamilies,
  planWalletActivation,
  resolveWalletState,
} from "./wallet-state";
import {
  readWalletSelection,
  selectedWalletKeys,
  writeWalletSelection,
} from "./wallet-selection";
import { preferenceStorage, useWidgetStorage } from "@/lib/widget-storage";
import { useWalletAuthPublisher } from "@/wallet/providers/auth-store";
import { useSheetChannel } from "@/wallet/picker/picker-context";
import { walletKey } from "@/wallet/wallet-utils";
import { walletAppName } from "@/wallet/account/wallet-labels";
import { brandDisplayName } from "@/wallet/runtime/evm/brands";
import { shortAddress } from "@aomi-labs/client";

/** How long a picked wallet may take its app's switch or connect step. */
const ACTIVATION_WAIT_MS = 60_000;

export function AomiWalletKitComposer({
  children,
  auth,
  evm,
  svm,
  execution,
  account = DISABLED_ACCOUNT_RUNTIME,
  additionalEvmWalletOptions = [],
  transformEvmIdentity,
  transformAccounts,
  canManageAccount,
  supportedChains,
}: AomiWalletKitComposerProps) {
  const [evmIdentityGraceVersion, bumpEvmIdentityGrace] = useState(0);
  const { registryStore, registryState } = evm;
  const accountId = account.guest ? undefined : account.user?.id;
  const [selectionVersion, setSelectionVersion] = useState(0);
  // A connected connector can keep following its own chain. The server
  // wallet's agent network is independent of that connector.
  const [agentEvmChainId, setAgentEvmChainId] = useState<number>();
  // An address the user removed from the account; no Verify nag for it
  // until the wallet app moves to another address.
  const [removedKey, setRemovedKey] = useState<string>();
  // The address the user picked that has not taken over signing yet.
  const [activating, setActivating] = useState<string>();
  const sheetChannel = useSheetChannel();
  const storage = useWidgetStorage();
  const selectionStorage = useMemo(() => preferenceStorage(storage), [storage]);
  const storedSelection = useMemo(
    () => readWalletSelection(selectionStorage, accountId),
    [accountId, selectionStorage, selectionVersion],
  );

  const registryEvmIdentity = useMemo(() => {
    const identity = evm.identity(Date.now());
    return transformEvmIdentity ? transformEvmIdentity(identity) : identity;
  }, [evmIdentityGraceVersion, evm, transformEvmIdentity]);

  const gracefulEvmIdentity = {
    identity: registryEvmIdentity,
    disconnectedAt: registryState.evmGrace.disconnectedAt,
    usingCachedIdentity: Boolean(
      registryState.evmGrace.disconnectedAt && registryEvmIdentity.address,
    ),
  };

  useEffect(() => {
    if (
      !gracefulEvmIdentity.usingCachedIdentity ||
      gracefulEvmIdentity.disconnectedAt === null
    ) {
      return;
    }

    const elapsed = Date.now() - gracefulEvmIdentity.disconnectedAt;
    const timeout = window.setTimeout(
      () => bumpEvmIdentityGrace((version) => version + 1),
      Math.max(0, EVM_IDENTITY_GRACE_MS - elapsed) + 1,
    );
    return () => window.clearTimeout(timeout);
  }, [
    gracefulEvmIdentity.disconnectedAt,
    gracefulEvmIdentity.usingCachedIdentity,
  ]);

  const accounts = useMemo(
    () =>
      buildWalletKitAccounts({
        accounts: [
          ...evm.accounts(Date.now()),
          ...(svm?.accounts(Date.now()) ?? []),
        ],
        accountWallets: account.wallets,
        transformAccounts,
        canManageAccount,
      }),
    [account.wallets, canManageAccount, evm, svm, transformAccounts],
  );
  const selection = useMemo(
    () =>
      selectedWalletKeys(
        storedSelection,
        registryState.activeByFamily,
        accountId ? account.wallets : undefined,
      ),
    [account.wallets, accountId, registryState.activeByFamily, storedSelection],
  );
  const mountedProviders = useMemo(
    () =>
      [...new Set([auth.provider, auth.sessionProvider, auth.embeddedProvider])]
        .filter((provider): provider is string => Boolean(provider))
        .filter((provider) => provider !== "none"),
    [auth.embeddedProvider, auth.provider, auth.sessionProvider],
  );
  const walletState = useMemo(
    () =>
      resolveWalletState({
        account:
          account.guest || account.status === "disabled"
            ? null
            : account.user
              ? {
                  id: account.user.id,
                  status:
                    account.status === "ready"
                      ? "ready"
                      : account.status === "error"
                        ? "error"
                        : "loading",
                }
              : auth.status === "authenticated"
                ? {
                    id: "pending",
                    status:
                      account.status === "error"
                        ? ("error" as const)
                        : ("loading" as const),
                  }
                : null,
        linked: account.wallets
          .filter((wallet) => wallet.kind !== "smart_account")
          .map((wallet) => ({
            id: wallet.id,
            family: wallet.family,
            address: wallet.address,
            kind:
              wallet.kind === "embedded" || wallet.kind === "agent"
                ? wallet.kind
                : "external",
            provider: wallet.provider,
            chainId: wallet.chainId,
            label: wallet.label ?? undefined,
            loginEmail:
              wallet.kind === "embedded"
                ? account.linkedAccounts.find(
                    (login) => login.provider === wallet.provider,
                  )?.email
                : undefined,
            walletApp: wallet.walletApp,
            capability: wallet.capability,
          })),
        connections: accounts
          .filter((connection) => connection.walletKind !== "smart_account")
          .map((connection) => ({
            id: connection.id,
            family: connection.family,
            address: connection.address,
            kind:
              connection.walletKind === "embedded" ? "embedded" : "external",
            provider: connection.provider,
            chainId: connection.chainId,
            walletName: connection.walletName,
            capability: connection.capability,
            manageable: connection.manageable,
            providerActions: connection.actions,
            signerReady:
              connection.walletKind !== "embedded" ||
              execution.canSignFor?.(connection.family, connection.address) ===
                true,
            signerSelectable:
              connection.walletKind === "embedded" &&
              execution.canSelectFor?.(
                connection.family,
                connection.address,
              ) === true,
          })),
        mountedProviders,
        providerSettled: execution.providerSettled,
        selection,
      }),
    [
      account.guest,
      account.guestUserId,
      account.guestAccountId,
      account.linkedAccounts,
      account.status,
      account.user,
      account.wallets,
      accounts,
      auth.status,
      execution,
      mountedProviders,
      selection,
    ],
  );

  const removedConnected = walletState.wallets.some(
    (wallet) => wallet.key === removedKey && wallet.connectionId,
  );
  useEffect(() => {
    if (removedKey && !removedConnected) setRemovedKey(undefined);
  }, [removedConnected, removedKey]);

  // The app the user signs with now becomes the wallet's saved app, so chat
  // and the trace show it on every device. Once per address and app, only
  // for the active self-custody wallet: an address that merely sits in a
  // second app does not flip it back and forth.
  const savedApps = useRef(new Set<string>());
  const saveWalletApp = account.updateWallet;
  useEffect(() => {
    if (!saveWalletApp) return;
    for (const row of walletState.wallets) {
      const app = walletAppName(row.walletName);
      if (
        !app ||
        !row.active ||
        !row.connected ||
        row.kind !== "external" ||
        !row.linkedWalletId ||
        brandDisplayName(row.walletApp) === app
      )
        continue;
      const once = `${row.key}:${app}`;
      if (savedApps.current.has(once)) continue;
      savedApps.current.add(once);
      saveWalletApp({ walletId: row.linkedWalletId, walletApp: app }).catch(
        (error) =>
          walletDebug("wallet-app:save-failed", { error: String(error) }),
      );
    }
  }, [saveWalletApp, walletState.wallets]);

  const activatingRow = activating
    ? walletState.wallets.find((wallet) => wallet.key === activating)
    : undefined;
  const activated = !activatingRow || Boolean(activatingRow.active);
  useEffect(() => {
    if (!activating) return;
    if (activated) {
      setActivating(undefined);
      return;
    }
    // The wallet app may never hand the address over; stop waiting quietly.
    const timeout = window.setTimeout(
      () => setActivating(undefined),
      ACTIVATION_WAIT_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [activated, activating]);
  // A switch or connect waits in the wallet sheet; closing it gives up.
  useEffect(
    () => sheetChannel?.onClosed(() => setActivating(undefined)),
    [sheetChannel],
  );
  // Privy signs in through its own modal. Once it closes the row
  // is Active, or the user gave up; either way stop waiting.
  const modalOpen = Boolean(auth.modalOpen);
  const modalWasOpen = useRef(modalOpen);
  useEffect(() => {
    const closed = modalWasOpen.current && !modalOpen;
    modalWasOpen.current = modalOpen;
    if (closed) setActivating(undefined);
  }, [modalOpen]);
  const wallets = useMemo(
    () =>
      activating
        ? walletState.wallets.map((wallet) =>
            wallet.key === activating && !wallet.active
              ? { ...wallet, activating: true }
              : wallet,
          )
        : walletState.wallets,
    [activating, walletState.wallets],
  );

  useEffect(() => {
    if (!accountId) return;
    let changed = false;
    for (const family of walletState.clearSelection) {
      writeWalletSelection(selectionStorage, accountId, family, undefined);
      changed = true;
    }
    for (const family of ["evm", "svm"] as const) {
      if (
        walletState.persist[family] &&
        storedSelection[family] !== walletState.persist[family]
      ) {
        writeWalletSelection(
          selectionStorage,
          accountId,
          family,
          walletState.persist[family],
        );
        changed = true;
      }
    }
    if (changed) setSelectionVersion((version) => version + 1);
  }, [
    accountId,
    selectionStorage,
    storedSelection,
    walletState.clearSelection,
    walletState.persist,
  ]);

  useEffect(() => {
    if (registryState.phase !== "stable") return;
    const registryAddress =
      registryState.activeByFamily.evm?.address.toLowerCase() ?? null;
    const liveAddress =
      gracefulEvmIdentity.identity.address?.toLowerCase() ?? null;
    if (registryAddress === liveAddress) return;
    walletDebug("registry:shadow-diff", {
      registryAddress,
      liveAddress,
      registryActive: registryState.activeByFamily.evm,
    });
  }, [
    gracefulEvmIdentity.identity.address,
    registryState.activeByFamily.evm,
    registryState.phase,
  ]);

  const adapter = useMemo<AomiWalletKit>(() => {
    const operatingEvm = walletState.wallets.find(
      (wallet) => wallet.family === "evm" && wallet.operating,
    );
    const operatingSvm = walletState.wallets.find(
      (wallet) => wallet.family === "svm" && wallet.operating,
    );
    // An agent wallet signs on the server: this device never signs for its
    // family, so its local signing paths are withheld below.
    const agents = agentFamilies(walletState.wallets);
    const agentEvm = agents.has("evm");
    const agentSvm = agents.has("svm");
    const address = operatingEvm?.address;
    const svmIdentity = svm?.identity(Date.now());
    const registryEvmConnected = registryState.connections.some(
      (connection) => connection.family === "evm",
    );
    const isConnected = Boolean(
      auth.status === "authenticated" ||
      registryEvmConnected ||
      address ||
      svmIdentity?.address,
    );
    const isBooting = auth.status === "booting" && !isConnected;
    const solanaWalletDescriptors =
      svm?.options.map((option) => ({
        name: option.label,
        installed: Boolean(option.installed),
        ready: option.ready !== false && option.status !== "unavailable",
        iconUrl: option.iconUrl,
      })) ?? [];
    const evmWalletOptions = [...evm.options, ...additionalEvmWalletOptions];
    const svmWalletOptions =
      svm?.options.map((option) => ({
        ...option,
        family: "svm" as const,
        kind: "solana" as const,
      })) ?? [];
    const selectAccount = async (id: string) => {
      const selected = accounts.find((candidate) => candidate.id === id);
      const saved = readWalletSelection(selectionStorage, accountId);
      const replacingAgent =
        selected &&
        account.wallets.some(
          (wallet) =>
            wallet.kind === "agent" &&
            wallet.family === selected.family &&
            walletKey(wallet.family, wallet.address) === saved[selected.family],
        );
      await actions.selectAccount(
        id,
        replacingAgent ? { waitForCosmeticSwitch: false } : undefined,
      );
      if (!selected || !accountId) return;
      const active =
        registryStore.getSnapshot().activeByFamily[selected.family];
      if (
        !active ||
        active.family !== selected.family ||
        walletKey(active.family, active.address) !==
          walletKey(selected.family, selected.address)
      ) {
        throw new Error(
          `Couldn’t switch to ${shortAddress(selected.address)}. Pick it in ${selected.walletName ?? "your wallet"} and try again.`,
        );
      }
      writeWalletSelection(
        selectionStorage,
        accountId,
        selected.family,
        walletKey(selected.family, selected.address),
      );
      setSelectionVersion((version) => version + 1);
    };
    const actions = buildWalletKitActions({
      selectAgentEvmNetwork: agentEvm ? setAgentEvmChainId : undefined,
      selectAgentSvmNetwork: agentSvm
        ? (id) => svm?.selectAgentNetwork?.(id)
        : undefined,
      accounts,
      auth: { ...auth, login: account.loginProvider ?? auth.login },
      evm,
      svm,
      execution,
      registryStore,
      evmAddress: address,
      registryEvmConnected,
      svmIdentity,
    });
    const hasAnyDisconnectablePath = Boolean(
      registryState.connections.length > 0 || svmIdentity?.address,
    );
    const identity = buildWalletKitIdentity({
      auth,
      evmWallet:
        agentEvm && operatingEvm
          ? {
              ...operatingEvm,
              chainId: agentEvmChainId ?? gracefulEvmIdentity.identity.chainId,
            }
          : operatingEvm,
      svmWallet: operatingSvm,
      isBooting,
      isConnected,
      svm,
    });
    return {
      identity,
      isReady: !isBooting,
      isSwitchingChain: evm.isSwitchingChain,
      isSettling: registryState.phase !== "stable",
      canConnect:
        Boolean(auth.canOpenModal) ||
        Boolean(solanaWalletDescriptors.length) ||
        Boolean(evmWalletOptions.length),
      canOpenAccountUI:
        Boolean(auth.openAccountUI) &&
        auth.status === "authenticated" &&
        identity.isConnected,
      canDisconnect: hasAnyDisconnectablePath,
      accounts,
      wallets,
      accountStatus: account.status,
      refreshAccount: account.refresh,
      accountError: account.error,
      accountConflict: account.conflict,
      accountGuest: account.guest,
      accountGuestUserId: account.guest ? account.guestUserId : undefined,
      accountGuestAccountId: account.guest ? account.guestAccountId : undefined,
      // Temporary Better Auth guests are a transport principal, never an
      // account-management principal. Keep that boundary at the adapter too,
      // so stale or non-canonical account responses cannot expose guest chrome.
      accountUser: account.guest ? undefined : account.user,
      accountLinkedAccounts: account.guest ? [] : account.linkedAccounts,
      accountWallets: account.guest ? [] : account.wallets,
      signOutAccount: account.signOut,
      deleteAccount: account.deleteAccount,
      updateAccount: account.updateAccount,
      linkWallet: account.linkWallet
        ? async (input) => {
            await account.linkWallet!(input);
            if (!accountId) return;
            writeWalletSelection(
              selectionStorage,
              accountId,
              input.family,
              walletKey(input.family, input.address),
            );
            setSelectionVersion((version) => version + 1);
          }
        : undefined,
      updateLinkedAccount: account.updateAuthIdentity,
      updateLinkedWallet: account.updateWallet,
      unlinkLinkedWallet: account.unlinkWallet
        ? async (walletId) => {
            await account.unlinkWallet!(walletId);
            const removed = walletState.wallets.find(
              (wallet) => wallet.linkedWalletId === walletId,
            );
            if (removed?.connectionId) setRemovedKey(removed.key);
          }
        : undefined,
      unlinkLinkedAccount: account.unlinkAuthIdentity,
      selectAccount,
      activateWallet: async (key) => {
        const plan = planWalletActivation(walletState.wallets, key);
        if (!plan) throw new Error("This wallet is not in your account.");
        if (plan.kind === "agent") {
          // No connector and no popup: the pick is the whole step.
          writeWalletSelection(selectionStorage, accountId, plan.family, key);
          setSelectionVersion((version) => version + 1);
          return "active";
        }
        setActivating(plan.kind === "active" ? undefined : key);
        if (plan.kind === "select") {
          await selectAccount(plan.accountId).catch((error: unknown) => {
            setActivating(undefined);
            throw error;
          });
          // The registry may resolve the pick to another address; say so
          // instead of leaving the previous wallet quietly in charge.
          const row = walletState.wallets.find((wallet) => wallet.key === key);
          const active = registryStore.getSnapshot().activeByFamily;
          const now = row && active[row.family];
          if (row && (!now || walletKey(row.family, now.address) !== key)) {
            setActivating(undefined);
            throw new Error(
              `Couldn’t switch to ${shortAddress(row.address)}. Pick it in ${row.brand ?? "your wallet"} and try again.`,
            );
          }
        }
        if (plan.kind === "active" || plan.kind === "select") return "active";
        if (plan.kind === "switch") {
          if (plan.appAccountId)
            void evm
              .requestAccountSwitch?.(plan.appAccountId)
              .catch(() => undefined);
          sheetChannel?.request({ kind: "switch", key });
          return "switching";
        }
        sheetChannel?.request({ kind: "connect", key });
        return "connecting";
      },
      openAddWallet: (family, onAdded) =>
        sheetChannel?.request({ kind: "add", family, onAdded }),
      openVerify: () => sheetChannel?.request({ kind: "verify" }),
      unlinkedWallet:
        account.user && !account.guest
          ? walletState.wallets.find(
              (wallet) =>
                wallet.state === "unlinked" && wallet.key !== removedKey,
            )
          : undefined,
      mergeAccount: account.mergeAccount,
      switchToMergeSource: account.switchToMergeSource,
      evmWallets: evmWalletOptions,
      connectEvmWallet: actions.connectEvmWallet,
      socialLoginOptions: auth.methods,
      // An external signer can stay ready while the selected auth SDK boots.
      // Publish its login capability only when that SDK can consume the intent.
      connectSocial:
        auth.status !== "booting" && auth.login
          ? actions.connectSocial
          : undefined,
      solanaWallets: solanaWalletDescriptors,
      connectSolanaWallet: actions.connectSolanaWallet,
      supportedChains,
      supportedNetworks: {
        evm: supportedChains,
        solana: svm?.supportedNetworks ?? [],
      },
      selectedSolanaNetwork: svm?.selectedNetwork,
      solanaNetworkSwitchRequiresReconnect:
        !agentSvm && Boolean(svmIdentity?.address),
      connect: actions.connect,
      disconnect: actions.disconnect,
      openAccountUI: actions.openAccountUI,
      switchChain: actions.switchChain,
      selectNetwork: actions.selectNetwork,
      ...(agentEvm
        ? {}
        : {
            sendTransaction: execution.evm.sendTransaction,
            preparePreparedEvmTransaction:
              execution.evm.preparePreparedEvmTransaction,
            sendPreparedEvmTransaction:
              execution.evm.sendPreparedEvmTransaction,
            sendPreparedEvmCalls: execution.evm.sendPreparedEvmCalls,
            getEvmCallsStatus: execution.evm.getEvmCallsStatus,
            waitForEvmReceipt: execution.evm.waitForEvmReceipt,
            supportsAtomicEvmBatch: execution.evm.supportsAtomicEvmBatch,
            signEvmTransaction: execution.evm.signEvmTransaction,
            signPreparedEvmMessage: execution.evm.signPreparedEvmMessage,
            signTypedData: execution.evm.signTypedData,
            signMessage: execution.evm.signMessage,
          }),
      getAccountCredential:
        auth.status === "authenticated" ? auth.getCredential : undefined,
      getAccountBearer: account.getAccountBearer,
      ...(agentSvm
        ? {}
        : {
            signSolanaTransaction: svm?.execution.signSolanaTransaction,
            signAllSolanaTransactions: svm?.execution.signAllSolanaTransactions,
            signSolanaMessage: svm?.execution.signSolanaMessage,
            sendSolanaTransaction: svm?.execution.sendSolanaTransaction,
            signAndSendSolanaTransaction:
              svm?.execution.signAndSendSolanaTransaction,
          }),
      solanaRpcHttpUrl: svm?.execution.solanaRpcHttpUrl,
      solanaRpcWsUrl: svm?.execution.solanaRpcWsUrl,
    };
  }, [
    registryState.phase,
    agentEvmChainId,
    auth,
    account.wallets,
    account.refresh,
    account.linkedAccounts,
    account.status,
    account.error,
    account.conflict,
    account.guest,
    account.deleteAccount,
    account.updateAccount,
    account.linkWallet,
    account.updateAuthIdentity,
    account.unlinkWallet,
    account.unlinkAuthIdentity,
    account.updateWallet,
    account.user,
    account.getAccountBearer,
    account.mergeAccount,
    account.switchToMergeSource,
    sheetChannel,
    removedKey,
    additionalEvmWalletOptions,
    accountId,
    accounts,
    evm,
    execution,
    gracefulEvmIdentity.identity.address,
    walletState.wallets,
    wallets,
    registryStore,
    selectionStorage,
    svm,
    supportedChains,
  ]);

  const publish = useWalletAuthPublisher();
  useLayoutEffect(() => {
    publish?.(adapter);
  }, [publish, adapter]);

  return (
    <AomiWalletKitContextProvider value={adapter}>
      {children}
    </AomiWalletKitContextProvider>
  );
}
