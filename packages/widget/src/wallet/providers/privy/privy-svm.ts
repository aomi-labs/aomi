"use client";

import type { SafeSvmWalletState } from "@/wallet/runtime/svm/wallet-runtime";

import type { PrivySolanaWallet } from "./privy-auth";

export function buildPrivySvmWalletState({
  wallet,
  wallets,
  setActiveAddress,
  requireSigner,
  signWithPrivy,
}: {
  wallet: PrivySolanaWallet | undefined;
  wallets: readonly PrivySolanaWallet[];
  requireSigner: () => void;
  setActiveAddress: (address: string | null) => void;
  /**
   * Signs through Privy's Solana hook, which shows Privy's confirmation like
   * its EVM signing does; the wallet's own `signTransaction` signs silently.
   */
  signWithPrivy?: (tx: unknown, address: string) => Promise<unknown>;
}): SafeSvmWalletState {
  return {
    publicKey: wallet?.address,
    connected: Boolean(wallet?.address),
    connecting: false,
    disconnecting: false,
    walletName: wallet ? `Privy Solana ${wallet.address}` : undefined,
    providerId: wallet ? "privy" : undefined,
    transport: wallet ? "embedded" : undefined,
    wallets: wallets.map((entry) => ({
      adapter: {
        name: `Privy Solana ${entry.address}`,
        readyState: "Installed" as const,
      },
      readyState: "Installed" as const,
    })),
    select: (walletName) => {
      if (!walletName) return;
      const target = wallets.find(
        (entry) => walletName.toString() === `Privy Solana ${entry.address}`,
      );
      if (target?.address) setActiveAddress(target.address);
    },
    connect: async () => undefined,
    disconnect: async () => setActiveAddress(null),
    signTransaction:
      wallet?.address && signWithPrivy
        ? async (tx) => (await signWithPrivy(tx, wallet.address)) as never
        : undefined,
    signAllTransactions: undefined,
    signMessage: wallet?.signMessage
      ? async (message) => {
          requireSigner();
          return wallet.signMessage!(message);
        }
      : undefined,
    // A raw send would bypass the configured confirmation hook.
    sendTransaction: undefined,
  };
}
