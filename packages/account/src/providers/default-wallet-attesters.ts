import { readAccountAuthEnv, type AccountAuthEnv } from "../better-auth/env";
import { listPrivyWalletsForUser } from "./privy";
import type { WalletAttesterRegistry } from "./wallet-attestation";

export function createDefaultWalletAttesters(
  env: AccountAuthEnv = readAccountAuthEnv(),
): WalletAttesterRegistry {
  const attesters: WalletAttesterRegistry = {};

  const privyAppId = env.privyAppId;
  const privyAppSecret = env.privyAppSecret;
  if (privyAppId && privyAppSecret) {
    attesters.privy = ({ subject }) =>
      listPrivyWalletsForUser({
        appId: privyAppId,
        appSecret: privyAppSecret,
        userId: subject,
      });
  }

  return attesters;
}
