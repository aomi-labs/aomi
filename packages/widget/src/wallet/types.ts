"use client";

import {
  type SvmCluster,
  type WalletEip712Payload,
  type WalletSolanaSignMessagePayload,
  type WalletSolanaSignPayload,
  type WalletTxPayload,
} from "@aomi-labs/client";
import type { Chain } from "viem";
import type {
  AccountRuntimeStatus,
  AccountConflict,
  AccountWallet,
  AomiUserRef,
  LinkWalletInput,
  LinkedAuthAccount,
  UpdateAccountInput,
  UpdateLinkedAccountInput,
  UpdateWalletInput,
} from "@/wallet/account/types";
import type { WalletRow } from "@/wallet/composer/wallet-state";

export type AomiSessionStatus = "booting" | "disconnected" | "connected";
export type WalletFamily = "evm" | "svm";
export type PublicWalletFamily = WalletFamily;
export type { SvmCluster };

export type SvmNetworkOption = {
  id: string;
  label: string;
  cluster: SvmCluster;
  rpcHttpUrl: string;
  rpcWsUrl?: string;
  isDefault?: boolean;
};

export type SvmNetworkConfigInput = {
  networks?: readonly SvmNetworkOption[];
  cluster?: SvmCluster;
  rpcHttpUrl?: string;
  rpcWsUrl?: string;
};

export type SvmWalletCapabilities = {
  canSignMessage?: boolean;
  canSignTransaction?: boolean;
  canSignAllTransactions?: boolean;
  canSendTransaction?: boolean;
  canSignAndSendTransaction?: boolean;
  /** Reported to the backend as `can_sign_v1_transaction`. */
  canSignV1Transaction?: boolean;
};

export type AomiNetworkTarget =
  | { family: "evm"; chainId: number }
  | { family: "svm"; networkId: string };
export type AomiWalletKind = "eoa" | "smart-account";
export type SessionProvider = "privy" | "custom" | (string & {});
export type EmbeddedProvider = "privy" | "aomi" | (string & {});
export type AuthProviderId = SessionProvider | "none" | "baseAccount";
export type WalletSource =
  | "injected"
  | "walletconnect"
  | "coinbase"
  | "baseAccount"
  | "embedded"
  | "stored"
  /** An Aomi agent wallet: signs on the server, never in this browser. */
  | "agent";

export type AomiLoginMethod =
  | "google"
  | "apple"
  | "facebook"
  | "x"
  | "discord"
  | "github"
  | "farcaster"
  | "telegram"
  | "email"
  | "phone"
  | "wagmi"
  | "passkey"
  | "wallet";

export type AomiSessionIdentity = {
  status: AomiSessionStatus;
  isConnected: boolean;
  /**
   * Connected EVM account address (0x...). When `walletKind === "smart-account"`
   * this is the smart account address; when `walletKind === "eoa"` it is the EOA.
   */
  address?: string;
  /** Whether the connected account is an EOA or an always-AA smart account. */
  walletKind?: AomiWalletKind;
  chainId?: number;
  /**
   * Connected SVM (Solana) wallet pubkey, base58. Independent of
   * `address` — one session can carry both an EVM and a
   * Solana wallet under one identity.
   */
  svmAddress?: string;
  /** Provider that authenticated the current session. */
  sessionProvider?: SessionProvider;
  /** Provider backing the active embedded wallet, when one is in use. */
  embeddedProvider?: EmbeddedProvider;
  /** How the active wallet signs or connects. */
  walletSource?: WalletSource;
  /** Stable subject inside the wallet provider, when exposed. */
  walletProviderSubject?: string;
  /** Auth method used within the wallet platform. */
  authMethod?: AomiLoginMethod;
  /** Verified auth value from the wallet platform, such as email or phone. */
  authValue?: string;
  /** Provider verification timestamp for `authValue`, unix seconds. */
  authVerifiedAt?: number;
  primaryLabel?: string;
  secondaryLabel?: string;
  svmCluster?: SvmCluster;
  svmWalletName?: string;
  svmTransport?: "extension" | "embedded" | "mwa";
  svmCapabilities?: SvmWalletCapabilities;
};

/**
 * One installable Solana wallet surface (e.g. Phantom, Solflare). Surfaced
 * by adapters so the UI can render an inline picker instead of guessing
 * the user's preferred wallet. `installed` is true when the wallet is
 * actually detected in the browser; `ready` is true when it can be
 * activated (either Installed or auto-loadable like in-browser providers).
 */
export type SvmWalletDescriptor = {
  name: string;
  ready: boolean;
  installed: boolean;
  iconUrl?: string;
};

export type AomiWalletOptionStatus =
  | "installed"
  | "available"
  | "qr"
  | "unavailable";
export type AomiWalletOptionFamily = WalletFamily | "multichain";
export type AomiWalletOptionKind =
  | "evm"
  | "solana"
  | "walletconnect"
  | "social";

/**
 * One connectable wallet or sign-in surface the adapter can activate.
 * UIs render these as normal wallet rows while the adapter remains free
 * to route the click through Privy, wagmi, wallet-adapter, etc.
 */
export type AomiWalletOption = {
  /** Warm a lazily installed provider on hover/focus. */
  preload?: () => void;
  id: string;
  connectorId?: string;
  label: string;
  family: AomiWalletOptionFamily;
  kind: AomiWalletOptionKind;
  status: AomiWalletOptionStatus;
  installed?: boolean;
  ready?: boolean;
  iconUrl?: string;
  description?: string;
};

export type AomiAccountAction =
  | { kind: "manage"; label?: string }
  | { kind: "disconnect"; label?: string }
  | { kind: "signout"; label?: string };

/**
 * One wallet account known to the adapter, tagged by family. The registry
 * may hold several per family (e.g. MetaMask + Privy-embedded EVM), but only
 * one per family is `active` (the live account reported to the backend).
 */
export type AomiAccount = {
  /**
   * Stable id: wagmi connector uid (EVM) or solana wallet name (Solana). When
   * one address is exposed by several connectors (e.g. Rabby impersonating
   * MetaMask via EIP-6963), this is the active/preferred connector's uid.
   */
  id: string;
  family: WalletFamily;
  address: string;
  /** Short display label, e.g. formatted address. */
  label?: string;
  /** Human wallet name, e.g. "MetaMask", "Phantom", "Privy". */
  walletName?: string;
  /** Provider that owns this account when it is an embedded/provider wallet. */
  provider?: SessionProvider | EmbeddedProvider;
  /** Runtime wallet kind for UI/account-linking classification. */
  walletKind?: "external" | "embedded" | "smart_account";
  /** EVM chain id of this connection, for per-row network labels. */
  chainId?: number;
  /** All wagmi connector uids exposing this address (EVM, dedup metadata). */
  connectorIds?: string[];
  /** True when this is the live account for its family. */
  active: boolean;
  /**
   * True when this account exposes an in-app management surface (e.g. the Privy
   * account modal). UIs render a "manage" affordance for it; external wallets
   * managed only in their own extension (MetaMask, Phantom) leave it unset.
   * The handler is the adapter's `openAccountUI({ family })`.
   */
  manageable?: boolean;
  /** Provider/runtime-owned actions the picker can render without provider
   * branching. When omitted, the composer derives the default manage /
   * disconnect / select action from account state. */
  actions?: readonly AomiAccountAction[];
  linked?: boolean;
  linkedVia?: "privy" | "challenge" | "import" | "observed" | (string & {});
  capability?: "read" | "write";
};

export type AomiTxResult = {
  txHash: string;
  txHashes?: string[];
  amount?: string;
  aaRequestedMode?: "4337" | "7702" | "none";
  aaResolvedMode?: "4337" | "7702" | "none";
  aaFallbackReason?: string;
  executionKind?: string;
  batched?: boolean;
  callCount?: number;
  sponsored?: boolean;
  SmartAccount4337?: string;
  Delegation7702?: string;
};

export type AomiTransactionExecution = {
  /** Chain the caller already selected before invoking the transaction path. */
  chainIdAlreadySelected?: number;
};

/**
 * Upstream wallet-provider credential the portal exchanges for an Aomi bearer.
 * Aliased to the client type (the same inline `@aomi-labs/client` edge already
 * used for `GetAccountBearer` below) so the shape cannot drift.
 */
export type AomiAccountCredential =
  import("@aomi-labs/client").ProviderCredential;

export type AomiAccountCredentialOptions = {
  /**
   * Ask the provider for a credential now, skipping any transient-failure
   * backoff the getter keeps for polling callers. One-shot login handoffs
   * (CLI device auth) set this; widgets that poll on every request must not.
   */
  fresh?: boolean;
};

export type AomiWalletKit = {
  identity: AomiSessionIdentity;
  isReady: boolean;
  isSwitchingChain: boolean;
  /** Wallet connections are still starting or rebuilding; don't open logins yet. */
  isSettling?: boolean;

  canConnect: boolean;
  canOpenAccountUI: boolean;
  canDisconnect: boolean;

  supportedChains?: readonly Chain[];
  supportedNetworks?: {
    evm: readonly Chain[];
    solana: readonly SvmNetworkOption[];
  };
  selectedSolanaNetwork?: SvmNetworkOption;
  solanaNetworkSwitchRequiresReconnect?: boolean;

  /** All wallet accounts known to the adapter, tagged by family. */
  accounts: readonly AomiAccount[];
  /** Canonical account-aware wallet state. Transport-only accounts stay above. */
  wallets: readonly WalletRow[];
  accountStatus?: AccountRuntimeStatus;
  refreshAccount?: (options?: { background?: boolean }) => Promise<void>;
  accountError?: string;
  accountConflict?: AccountConflict;
  /** The current Portal session is temporary and must not own linked wallets. */
  accountGuest?: boolean;
  /** Confirmed guest cookie identity for restoring that browser's chats. */
  accountGuestUserId?: string;
  /** The guest's canonical account id, as the backend and analytics name it. */
  accountGuestAccountId?: string;
  accountUser?: AomiUserRef;
  accountLinkedAccounts?: readonly LinkedAuthAccount[];
  accountWallets?: readonly AccountWallet[];
  signOutAccount?: () => Promise<void>;
  deleteAccount?: () => Promise<void>;
  updateAccount?: (input: UpdateAccountInput) => Promise<void>;
  linkWallet?: (input: LinkWalletInput) => Promise<void>;
  updateLinkedAccount?: (input: UpdateLinkedAccountInput) => Promise<void>;
  updateLinkedWallet?: (input: UpdateWalletInput) => Promise<void>;
  unlinkLinkedWallet?: (walletId: string) => Promise<void>;
  unlinkLinkedAccount?: (identityId: string) => Promise<void>;
  /** Make `accounts[id]` the active account for its family. */
  selectAccount: (id: string) => Promise<void>;
  /**
   * Make the wallet row `key` the active address for its family. Instant when
   * the address is ready; otherwise opens the switch card or the connect step.
   */
  activateWallet?: (
    key: string,
  ) => Promise<"active" | "switching" | "connecting">;
  /** Open the wallet sheet in add mode, with one family's wallets if given.
   * `onAdded` hears of the wallet added there, never of one that comes later. */
  openAddWallet?: (
    family?: WalletFamily,
    onAdded?: (wallet: { family: WalletFamily; address: string }) => void,
  ) => void;
  /** Ask the connected address that is not in the account for its signature. */
  openVerify?: () => void;
  /** A connected address that is not in the account yet (badge state). */
  unlinkedWallet?: WalletRow;
  /** Merge the account a link conflict revealed into this one. */
  mergeAccount?: (ticket: string) => Promise<{ chats: number }>;
  /** Sign this browser in to the account a link conflict revealed instead. */
  switchToMergeSource?: (ticket: string) => Promise<void>;

  /**
   * Installed/loadable Solana wallets the adapter can attach to. Empty
   * (or undefined) when the adapter doesn't support Solana or has no
   * detected wallets. UIs use this to render an inline picker so users
   * pick their wallet explicitly rather than relying on auto-detection.
   */
  solanaWallets?: readonly SvmWalletDescriptor[];
  /**
   * EVM wallet connectors the adapter can attach to. This keeps the picker
   * wallet-brand-first even when the actual connector plumbing comes from
   * Privy/wagmi.
   */
  evmWallets?: readonly AomiWalletOption[];
  /**
   * Attach a specific EVM wallet by option id (matches `evmWallets[].id`).
   */
  connectEvmWallet?: (id: string) => Promise<void>;
  /**
   * Non-wallet account sign-in options, e.g. Google or email. These are
   * rendered separately from wallet brands so users don't have to learn
   * the underlying provider name.
   */
  socialLoginOptions?: readonly AomiWalletOption[];
  connectSocial?: (id: string) => Promise<void>;
  /**
   * Attach a specific Solana wallet by name (matches
   * `solanaWallets[].name`). The promise resolves once the wallet adapter
   * reports connected (or rejects if the wallet popup is cancelled).
   */
  connectSolanaWallet?: (name: string) => Promise<void>;

  connect: (options?: { family?: PublicWalletFamily }) => Promise<void>;
  openAccountUI?: (options?: { family?: PublicWalletFamily }) => Promise<void>;
  /**
   * Disconnect from the wallet. By default disconnects everything;
   * pass `{ family }` to disconnect a specific family while leaving the
   * other connected (e.g. drop just Solana while keeping the EVM Privy
   * session, or vice versa). `{ family: "all" }` clears both.
   *
   * Adapters that can't selectively disconnect should still implement
   * this and disconnect everything regardless of `family`; the picker's
   * per-family sections only rely on a best-effort behavior here.
   */
  disconnect?: (options?: {
    family?: PublicWalletFamily | "all";
    /** Disconnect a single account by `AomiAccount.id` (EVM only). */
    accountId?: string;
    /** Log out the provider that owns the account while preserving unrelated wallets. */
    providerSignOut?: boolean;
  }) => Promise<void>;

  switchChain?: (chainId: number) => Promise<void>;
  selectNetwork?: (target: AomiNetworkTarget) => Promise<void>;

  sendTransaction?: (
    payload: WalletTxPayload,
    execution?: AomiTransactionExecution,
  ) => Promise<AomiTxResult>;
  sendPreparedEvmTransaction?: import("@aomi-labs/client").EvmWallet["sendPreparedTransaction"];
  preparePreparedEvmTransaction?: import("@aomi-labs/client").EvmWallet["preparePreparedTransaction"];
  getEvmCallsStatus?: import("@aomi-labs/client").EvmWallet["getCallsStatus"];
  sendPreparedEvmCalls?: import("@aomi-labs/client").EvmWallet["sendPreparedCalls"];
  waitForEvmReceipt?: import("@aomi-labs/client").EvmWallet["waitForReceipt"];
  supportsAtomicEvmBatch?: import("@aomi-labs/client").EvmWallet["supportsAtomicBatch"];
  signEvmTransaction?: import("@aomi-labs/client").EvmWallet["signTransaction"];
  signPreparedEvmMessage?: import("@aomi-labs/client").EvmWallet["signPreparedMessage"];
  signTypedData?: (
    payload: WalletEip712Payload,
  ) => Promise<{ signature: string }>;
  signMessage?: (
    payload: WalletEip712Payload,
  ) => Promise<{ signature: string }>;
  /**
   * Sign a Solana transaction with the user's wallet. Singular and
   * sign-only — apps submit the returned signed tx through their own
   * RPC. The host doesn't decode or broadcast Solana txs.
   *
   * `payload.unsignedTx` is base64 of `VersionedTransaction.serialize()`
   * (legacy `Transaction` is also acceptable). Implementations should
   * try the versioned-tx path first and fall back to legacy on
   * deserialization failure, mirroring what wallet adapters do.
   *
   * Optional like `signTypedData` — adapters that don't support Solana
   * (e.g. base-account) leave it undefined; the wallet Action handler rejects
   * the request with a "Solana wallet provider is not ready" error in
   * that case.
   */
  signSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signedTx: string }>;
  /** Several transactions in one wallet prompt, answered in order. */
  signAllSolanaTransactions?: (
    payloads: WalletSolanaSignPayload[],
  ) => Promise<{ signedTx: string }[]>;
  signSolanaMessage?: (
    payload: WalletSolanaSignMessagePayload,
  ) => Promise<{ signature: string }>;
  sendSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signature: string; signedTx?: string }>;
  signAndSendSolanaTransaction?: (
    payload: WalletSolanaSignPayload,
  ) => Promise<{ signature: string; signedTx?: string }>;
  /**
   * Return an upstream wallet-provider credential that the portal can exchange
   * for a short-lived Aomi bearer.
   */
  getAccountCredential?: (
    options?: AomiAccountCredentialOptions,
  ) => Promise<AomiAccountCredential | null>;
  getAccountBearer?: import("@aomi-labs/client").GetAccountBearer;
  solanaRpcHttpUrl?: string;
  solanaRpcWsUrl?: string;
};
