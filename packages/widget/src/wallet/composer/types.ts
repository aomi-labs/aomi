"use client";

import {
  type WalletEip712Payload,
  type WalletTxPayload,
} from "@aomi-labs/client";
import type { Chain } from "viem";
import type { Connector } from "wagmi";
import type {
  AomiAccount,
  AomiAccountCredential,
  AomiAccountCredentialOptions,
  AomiSessionIdentity,
  AomiTransactionExecution,
  AomiLoginMethod,
  AomiTxResult,
  AuthProviderId,
  AomiWalletOption,
  SvmNetworkOption,
  WalletFamily,
  WalletSource,
} from "@/wallet/types";
import type { EvmWalletRuntime } from "@/wallet/runtime/evm/wallet-runtime";
import type { SafeSvmWalletState } from "@/wallet/runtime/svm/wallet-runtime";
import type { buildSvmTransactionMethods } from "@/wallet/runtime/svm/transactions";
import type { AccountRuntime } from "@/wallet/account/types";
import type { EvmIdentity } from "@/wallet/registry/selectors";
import type {
  NativeWalletExecutionPolicy,
  WalletExecutionKitState,
} from "@/wallet/execution/wallet-execution";

export type AuthRuntimeStatus = "booting" | "authenticated" | "unauthenticated";

export type AuthRuntime = {
  provider: AuthProviderId;
  /** Public tenant scope for session and link-intent isolation. */
  instanceId?: string;
  status: AuthRuntimeStatus;
  subject?: string;
  primaryLabel?: string;
  authMethod?: AomiLoginMethod;
  authValue?: string;
  sessionProvider?: AomiSessionIdentity["sessionProvider"];
  embeddedProvider?: AomiSessionIdentity["embeddedProvider"];
  providerLabel?: string;
  methods: readonly AomiWalletOption[];
  canOpenModal: boolean;
  /** The provider's own sign-in modal is showing. */
  modalOpen?: boolean;
  /** Why the last provider login didn't finish. */
  error?: string;
  clearError?: () => void;
  /** This login got a provider wallet after it was exchanged. */
  lateWallets?: boolean;
  login?: (reason: string, step?: string) => Promise<void>;
  logout?: () => Promise<void>;
  openAccountUI?: (reason: string, step?: string) => Promise<void>;
  startFlow?: (reason: string) => void;
  getCredential?: (
    options?: AomiAccountCredentialOptions,
  ) => Promise<AomiAccountCredential | null>;
};

export type SvmIdentity = {
  address?: string;
  walletName?: string;
  cluster?: AomiSessionIdentity["svmCluster"];
  walletSource?: WalletSource;
  transport?: AomiSessionIdentity["svmTransport"];
  capabilities?: AomiSessionIdentity["svmCapabilities"];
};

export type WalletRuntimeIdentity<F extends WalletFamily> = F extends "evm"
  ? EvmIdentity
  : SvmIdentity;

export type WalletRuntime<F extends WalletFamily> = {
  status: "ready" | "unavailable";
  registryStore: import("@/wallet/registry/store").WalletRegistryStore;
  identity: (now: number) => WalletRuntimeIdentity<F>;
  accounts: (now: number) => AomiAccount[];
  activeAccount?: AomiAccount;
  options: readonly AomiWalletOption[];
  connect: (optionId?: string) => Promise<void>;
  disconnect: (accountId?: string) => Promise<void>;
  selectAccount: (accountId: string) => Promise<void>;
  selectNetwork: (networkId: string | number) => Promise<void>;
};

export type SvmWalletRuntime = WalletRuntime<"svm"> & {
  selectAgentNetwork?: (networkId: string | number) => void;
  supportedNetworks: readonly SvmNetworkOption[];
  selectedNetwork?: SvmNetworkOption;
  execution: SvmExecutionRuntime;
};

export type EvmExecutionRuntime = {
  sendPreparedEvmTransaction?: import("@aomi-labs/client").EvmWallet["sendPreparedTransaction"];
  preparePreparedEvmTransaction?: import("@aomi-labs/client").EvmWallet["preparePreparedTransaction"];
  getEvmCallsStatus?: import("@aomi-labs/client").EvmWallet["getCallsStatus"];
  sendPreparedEvmCalls?: import("@aomi-labs/client").EvmWallet["sendPreparedCalls"];
  waitForEvmReceipt?: import("@aomi-labs/client").EvmWallet["waitForReceipt"];
  supportsAtomicEvmBatch?: import("@aomi-labs/client").EvmWallet["supportsAtomicBatch"];
  signEvmTransaction?: import("@aomi-labs/client").EvmWallet["signTransaction"];
  signPreparedEvmMessage?: import("@aomi-labs/client").EvmWallet["signPreparedMessage"];
  sendTransaction?: (
    payload: WalletTxPayload,
    execution?: AomiTransactionExecution,
  ) => Promise<AomiTxResult>;
  signTypedData?: (p: WalletEip712Payload) => Promise<{ signature: string }>;
  signMessage?: (p: WalletEip712Payload) => Promise<{ signature: string }>;
  activeConnector?: Connector;
  capabilities?: WalletExecutionKitState["capabilities"];
  chainsById: Record<number, Chain>;
  currentChainId?: number;
  getWalletClientFor: EvmWalletRuntime["getWalletClientFor"];
  sendCallsSyncAsync: EvmWalletRuntime["sendCallsSyncAsync"];
  sendTransactionAsync: EvmWalletRuntime["sendTransactionAsync"];
  nativeWalletExecution?: NativeWalletExecutionPolicy;
  waitForTransactionReceipt?: WalletExecutionKitState["waitForTransactionReceipt"];
  shouldUseExternalSigner: boolean;
  signMessageAsync: EvmWalletRuntime["signMessageAsync"];
  signTypedDataAsync: EvmWalletRuntime["signTypedDataAsync"];
  switchChainAsync: EvmWalletRuntime["switchChainAsync"];
  walletClient: EvmWalletRuntime["walletClient"];
};

export type SvmExecutionRuntime = ReturnType<typeof buildSvmTransactionMethods>;

export type ExecutionRuntime = {
  evm: EvmExecutionRuntime;
  canSignFor?: (family: "evm" | "svm", address: string) => boolean;
  canSelectFor?: (family: "evm" | "svm", address: string) => boolean;
  providerSettled?: (family: "evm" | "svm", provider: string) => boolean;
};

export type AccountTransform = (accounts: AomiAccount[]) => AomiAccount[];

export type EvmIdentityTransform = (identity: EvmIdentity) => EvmIdentity;

export type AomiWalletKitComposerProps = {
  children: React.ReactNode;
  auth: AuthRuntime;
  evm: EvmWalletRuntime;
  svm?: SvmWalletRuntime;
  execution: ExecutionRuntime;
  account?: AccountRuntime;
  additionalEvmWalletOptions?: readonly AomiWalletOption[];
  transformEvmIdentity?: EvmIdentityTransform;
  transformAccounts?: AccountTransform;
  canManageAccount?: (account: AomiAccount) => boolean;
  supportedChains: readonly Chain[];
};
