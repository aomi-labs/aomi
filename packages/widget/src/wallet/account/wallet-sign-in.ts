import {
  buildSiweMessage,
  buildSiwsMessage,
  buildWalletLinkMessage,
  withBrowserSessionTransition,
  type AomiAccount,
} from "@aomi-labs/client";
import type { SvmWalletRuntime } from "../composer/types";
import type { EvmWalletRuntime } from "../runtime/evm/wallet-runtime";
import type { SvmCluster } from "../types";
import type { AccountRuntime, AomiBackendAccountResponse } from "./types";
import { messageConfigFromNonce, type AuthMessageConfig } from "./auth-message";
import { resolveLinkedWalletName, walletAppName } from "./wallet-labels";
import { utf8ToBase64 } from "./encoding";

type AccountClient = Pick<
  AomiAccount,
  | "getWalletLinkNonce"
  | "linkWallet"
  | "siweNonce"
  | "verifySiwe"
  | "siwsNonce"
  | "verifySiws"
>;

/** The active Solana signer, when one is connected. */
export type ActiveSvmSigner = {
  address?: string;
  cluster: SvmCluster;
  external: boolean;
  walletName?: string;
  signMessage?: SvmWalletRuntime["execution"]["signSolanaMessage"];
  /** The wallet refused `cluster` and signed on this one: it is the wallet's network. */
  adoptCluster?: (cluster: SvmCluster) => void;
};

/**
 * Sign in with, or link, the wallet the user picked. A signed-out user (or a
 * guest) signs in with it; a signed-in user links it to the account. A guest
 * keeps its session for the sign-in so the server merges the guest's chats in.
 * Returns the account when the backend sends it back with the link.
 */
export async function linkAccountWallet(
  input: {
    accountClient: AccountClient;
    account: AomiBackendAccountResponse | null;
    /** Widget wallet mode signs in through the widget session instead. */
    walletSessionSignIn?: () => Promise<unknown>;
    evm: EvmWalletRuntime;
    activeEvmAddress?: string;
    activeEvmChainId?: number;
    svm: ActiveSvmSigner;
    messageConfig: AuthMessageConfig;
  },
  wallet: Parameters<NonNullable<AccountRuntime["linkWallet"]>>[0],
): Promise<AomiBackendAccountResponse | undefined> {
  const { accountClient, account, evm, svm, messageConfig } = input;
  const signedIn = Boolean(account?.user) && !account?.guest;
  if (input.walletSessionSignIn && !signedIn) {
    const activeAddress =
      wallet.family === "svm" ? svm.address : input.activeEvmAddress;
    const matches =
      wallet.family === "svm"
        ? wallet.address === activeAddress
        : wallet.address.toLowerCase() === activeAddress?.toLowerCase();
    if (!matches) throw new Error("Select this wallet before connecting it");
    await input.walletSessionSignIn();
    return;
  }
  if (wallet.family === "svm") {
    const signMessage = svm.signMessage;
    if (
      !svm.address ||
      wallet.address !== svm.address ||
      !svm.external ||
      !signMessage
    ) {
      throw new Error(
        "Connecting a wallet requires the active external Solana signer",
      );
    }
    const walletApp = walletAppName(svm.walletName);
    const live = wallet.live ?? (() => true);
    const sign = async (message: string, chainId: SvmCluster) => {
      // The nonce request can outlive the sheet; a stale one never prompts.
      if (!live()) throw new Error("Signing was cancelled.");
      return signMessageWithActiveSvm(signMessage, message, chainId);
    };
    if (!signedIn) {
      await onWalletCluster(svm, live, (chainId) =>
        signInWithSvmWallet({
          accountClient,
          address: wallet.address,
          chainId,
          walletApp,
          messageConfig,
          signMessage: (message) => sign(message, chainId),
        }),
      );
      return;
    }
    return onWalletCluster(svm, live, async (chainId) => {
      const nonceResult = await accountClient.getWalletLinkNonce({
        address: wallet.address,
        chainId,
      });
      const message = buildSiwsMessage({
        address: wallet.address,
        chainId,
        nonce: nonceResult.nonce,
        intent: "link",
        ...messageConfigFromNonce(nonceResult, messageConfig),
      });
      const result = await accountClient.linkWallet({
        family: "svm",
        address: wallet.address,
        chainId,
        walletApp,
        message,
        signature: await sign(message, chainId),
        nonce: nonceResult.nonce,
      });
      return result.account;
    });
  }
  if (!evm.signMessageForAccount && !evm.signMessageAsync) {
    throw new Error("Connecting a wallet requires an active EVM signer");
  }
  const chainId = wallet.chainId ?? input.activeEvmChainId;
  if (!chainId)
    throw new Error("Connecting a wallet requires an EVM network id");
  const accountId = wallet.accountId;
  const signMessageForAccount = evm.signMessageForAccount;
  const signMessage = (message: string) =>
    accountId && signMessageForAccount
      ? signMessageForAccount({ accountId, chainId, message })
      : signMessageWithActiveEvm(evm.signMessageAsync, message);
  // The app being linked, not whichever wallet is the active signer: linking
  // MetaMask while a Privy wallet is active records MetaMask.
  const walletApp = walletAppName(
    resolveLinkedWalletName({
      accounts: evm.accounts(Date.now()),
      accountId,
      address: wallet.address,
      fallbackWalletName: evm.activeEvmConnection?.walletName,
    }),
  );
  if (!signedIn) {
    await signInWithEvmWallet({
      accountClient,
      address: wallet.address as `0x${string}`,
      chainId,
      walletApp,
      signMessage,
      messageConfig,
    });
    return;
  }
  const nonceResult = await accountClient.getWalletLinkNonce({
    address: wallet.address,
    chainId,
  });
  const message = buildWalletLinkMessage({
    address: wallet.address,
    chainId,
    nonce: nonceResult.nonce,
    ...messageConfigFromNonce(nonceResult, messageConfig),
  });
  const signature = await signMessage(message);
  const result = await accountClient.linkWallet({
    family: "evm",
    address: wallet.address,
    chainId,
    walletApp,
    message,
    signature,
    nonce: nonceResult.nonce,
  });
  return result.account;
}

async function signMessageWithActiveEvm(
  signMessageAsync: EvmWalletRuntime["signMessageAsync"],
  message: string,
): Promise<`0x${string}`> {
  if (!signMessageAsync) {
    throw new Error("Connecting a wallet requires an active EVM signer");
  }
  return (await (
    signMessageAsync as (args: { message: string }) => Promise<`0x${string}`>
  )({ message })) as `0x${string}`;
}

async function signInWithEvmWallet(input: {
  accountClient: AccountClient;
  address: `0x${string}`;
  chainId: number;
  walletApp?: string;
  signMessage: (message: string) => Promise<`0x${string}`>;
  messageConfig: AuthMessageConfig;
}): Promise<void> {
  await withBrowserSessionTransition(async () => {
    const nonceResult = await input.accountClient.siweNonce();
    const message = buildSiweMessage({
      address: input.address,
      chainId: input.chainId,
      nonce: nonceResult.nonce,
      ...messageConfigFromNonce(nonceResult, input.messageConfig),
    });
    const signature = await input.signMessage(message);
    await input.accountClient.verifySiwe({
      message,
      signature,
      walletApp: input.walletApp,
    });
  });
}

const SVM_SIGN_IN_CLUSTERS: readonly SvmCluster[] = [
  "solana:mainnet",
  "solana:devnet",
  "solana:testnet",
];

// Phantom: "The app's signature request cannot be shown as the chain ID does
// not match the provided chain ID for verification." Other wording, a user
// dismissal included, is not this refusal and is never retried.
const WALLET_CLUSTER_MISMATCH =
  /signature request cannot be shown as the chain id does not match/i;

/** The wallet refused to show the message: its Chain ID isn't the wallet's network. */
class WalletClusterMismatchError extends Error {}

/**
 * Phantom refuses a SIWS message whose Chain ID isn't its own network, and no
 * wallet API exposes that network. On that refusal only, and while the caller
 * is still live, try the next cluster; each attempt binds a fresh nonce to its
 * own Chain ID. The cluster that signs after a refusal is the wallet's network.
 */
async function onWalletCluster<T>(
  { cluster: preferred, adoptCluster }: ActiveSvmSigner,
  live: () => boolean,
  attempt: (cluster: SvmCluster) => Promise<T>,
): Promise<T> {
  let mismatch: unknown;
  for (const cluster of [
    preferred,
    ...SVM_SIGN_IN_CLUSTERS.filter((other) => other !== preferred),
  ]) {
    if (mismatch && !live()) break;
    try {
      const result = await attempt(cluster);
      // A flow the user has left must not move the network under the next one.
      if (mismatch && live()) adoptCluster?.(cluster);
      return result;
    } catch (error) {
      if (!(error instanceof WalletClusterMismatchError)) throw error;
      mismatch = error;
    }
  }
  throw mismatch;
}

async function signMessageWithActiveSvm(
  signMessage: NonNullable<SvmWalletRuntime["execution"]["signSolanaMessage"]>,
  message: string,
  chainId: SvmCluster,
): Promise<string> {
  try {
    const result = await signMessage({
      message: utf8ToBase64(message),
      cluster: chainId,
      description: "Authorize this Solana wallet for your Aomi account.",
    });
    return result.signature;
  } catch (error) {
    const text = (error as { message?: unknown } | null)?.message;
    if (typeof text === "string" && WALLET_CLUSTER_MISMATCH.test(text)) {
      throw new WalletClusterMismatchError(text, { cause: error });
    }
    throw error;
  }
}

async function signInWithSvmWallet(input: {
  accountClient: AccountClient;
  address: string;
  chainId: SvmCluster;
  walletApp?: string;
  signMessage: (message: string) => Promise<string>;
  messageConfig: AuthMessageConfig;
}): Promise<void> {
  await withBrowserSessionTransition(async () => {
    const nonceResult = await input.accountClient.siwsNonce({
      walletAddress: input.address,
      chainId: input.chainId,
    });
    const message = buildSiwsMessage({
      address: input.address,
      chainId: input.chainId,
      nonce: nonceResult.nonce,
      intent: "sign-in",
      ...messageConfigFromNonce(nonceResult, input.messageConfig),
    });
    const signature = await input.signMessage(message);
    await input.accountClient.verifySiws({
      message,
      signature,
      walletAddress: input.address,
      chainId: input.chainId,
      walletApp: input.walletApp,
    });
  });
}
