import type { ReactNode } from "react";
import { WalletSignInOptionsContext } from "@aomi-labs/widget/host-composition";

const descriptions: Record<string, string> = {
  email: "We send you a one-time code",
  wallet: "Choose a wallet to sign in",
  para: "Recover your Para account",
};

const labels = {
  google: "Continue with Google",
  email: "Continue with email",
  retry: "Retry loading sign-in methods",
  wallet: "Use a wallet",
  privy: "Privy",
  para: "Para",
  back: "Other sign-in methods",
};

type Actions = Partial<Record<keyof typeof labels, () => void | Promise<void>>>;

export function SignInOptions({
  children,
  ...actions
}: Actions & { children: ReactNode }) {
  const methods = (Object.keys(labels) as (keyof Actions)[]).flatMap((id) => {
    const connect = actions[id];
    if (!connect) return [];
    return [
      {
        id,
        label: labels[id],
        description: descriptions[id],
        connect: async () => connect(),
        family: "multichain" as const,
        kind: "social" as const,
        status: "available" as const,
      },
    ];
  });
  return (
    <WalletSignInOptionsContext.Provider value={methods}>
      {children}
    </WalletSignInOptionsContext.Provider>
  );
}
