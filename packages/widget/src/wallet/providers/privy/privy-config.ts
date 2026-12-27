import type { WalletProviderAdapter } from "../provider-registry";

/** Shared by the lazy and eager entry points, with no SDK imports. */
export const privyConfig = {
  id: "privy",
  instanceId: (providers) =>
    providers?.privy ? providers.privy.appId?.trim() : undefined,
  detectSugar: (input) => {
    if (
      input.auth !== false &&
      input.auth?.provider === "privy" &&
      "appId" in input.auth
    ) {
      return {
        children: input.children,
        providers: {
          privy: {
            appId: input.auth.appId,
            appName: input.auth.appName,
          },
        },
        auth: { provider: "privy", methods: input.auth.methods },
      };
    }
    return null;
  },
} satisfies WalletProviderAdapter;
