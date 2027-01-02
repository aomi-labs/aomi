import type { ReactNode } from "react";
import { WalletSignInOptionsContext } from "@aomi-labs/widget/host-composition";

/** The rows of every Portal sign-in, normal or to connect an app, in this order. */
const labels = {
  google: "Continue with Google",
  email: "Continue with email",
  retry: "Retry loading sign-in methods",
  wallet: "Continue with a wallet",
  more: "More ways to sign in",
  back: "Other sign-in methods",
};

type Actions = Partial<Record<keyof typeof labels, () => void | Promise<void>>>;

export function SignInOptions({
  children,
  provider,
  ...actions
}: Actions & {
  /** The wallet kit's provider that runs these rows; unset, the host runs them. */
  provider?: "privy";
  children: ReactNode;
}) {
  const methods = (Object.keys(labels) as (keyof Actions)[]).flatMap((id) => {
    const connect = actions[id];
    if (!connect) return [];
    return [
      {
        id,
        ...(provider && { provider, method: id === "more" ? undefined : id }),
        label: labels[id],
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
