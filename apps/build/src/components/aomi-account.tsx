import type { ReactNode } from "react";
import { AomiWalletKitProvider } from "@aomi-labs/widget/host-composition";

/**
 * The Aomi account a chat on a Build page runs under: the same account as in
 * Chat, signed in on this host. GitHub says who publishes, never who chats.
 */
export function AomiAccount({
  agent,
  children,
}: {
  agent: string;
  children: ReactNode;
}) {
  return (
    <AomiWalletKitProvider
      preset="wallets-only"
      agent={agent}
      account={{
        mode: "aomi-backend",
        baseUrl: "/",
        ...(typeof window !== "undefined"
          ? {
              authDomain: window.location.host,
              authUri: window.location.origin,
            }
          : {}),
      }}
    >
      {children}
    </AomiWalletKitProvider>
  );
}
