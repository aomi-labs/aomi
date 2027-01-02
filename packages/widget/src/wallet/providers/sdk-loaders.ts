import { createElement } from "react";
import type { PrivyLoginProps } from "./privy/privy-login";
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

/** Privy's sign-in alone: no wallet runtime, smart wallets or Solana entry. */
export async function loadPrivyLogin() {
  const { PrivyAccountLogin } = await import("./privy/privy-login");
  try {
    const auth = await import("@privy-io/react-auth");
    return {
      default: (props: PrivyLoginProps & { appId: string }) =>
        createElement(PrivyAccountLogin, { auth, ...props }),
    };
  } catch (cause) {
    throw new MissingWalletSdkError("Privy", ["@privy-io/react-auth"], cause);
  }
}
