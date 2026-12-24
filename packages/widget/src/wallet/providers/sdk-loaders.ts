import type { WalletProviderAdapter } from "./provider-registry";
import { setPrivySdk } from "./privy/privy-sdk";

/** The host chose a provider whose optional SDK package is not installed. */
export class MissingWalletSdkError extends Error {
  constructor(provider: string, packages: readonly string[], cause: unknown) {
    super(
      `For ${provider} sign-in, run npm install ${packages.join(" ")} in the host app.`,
      { cause },
    );
    this.name = "MissingWalletSdkError";
  }
}

// Each SDK import sits directly inside a try block: bundlers then treat the
// optional peer as optional, so hosts that never install it still build.

export async function loadPrivyAdapter(): Promise<WalletProviderAdapter> {
  try {
    const [auth, smartWallets, solana] = await Promise.all([
      import("@privy-io/react-auth"),
      import("@privy-io/react-auth/smart-wallets"),
      import("@privy-io/react-auth/solana"),
    ]);
    setPrivySdk({ auth, smartWallets, solana });
  } catch (cause) {
    throw new MissingWalletSdkError("Privy", ["@privy-io/react-auth"], cause);
  }
  return (await import("./privy/privy-adapter")).privyAdapter;
}
