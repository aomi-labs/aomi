import type {
  AuthConfig,
  AuthMethodId,
  ProvidersConfig,
  WidgetAuthConfig,
} from "@/wallet/config/types";

export type PrivyAuthOptions = {
  /** Privy public agent ID. */
  appId: string;
  appName?: string;
  appLogoUrl?: string;
  methods?: readonly AuthMethodId[];
};

export type AomiWidgetAuth =
  | { type: "browser_wallet" }
  | ({ type: "privy" } & PrivyAuthOptions);

/** Sign in with Privy. The widget loads the Privy SDK only when this is used. */
export function privyAuth(options: PrivyAuthOptions): AomiWidgetAuth {
  return { type: "privy", ...options };
}

export type ResolvedWidgetAuth = {
  auth: AuthConfig;
  providers?: ProvidersConfig;
  widgetAuth: WidgetAuthConfig;
};

/** Turn the public auth prop into wallet-kit config, or explain what is wrong. */
export function resolveWidgetAuth(
  auth: AomiWidgetAuth | undefined,
): ResolvedWidgetAuth | { error: string } {
  if (!auth || auth.type === "browser_wallet")
    return { auth: false, widgetAuth: { mode: "wallet" } };
  if (auth.type === "privy") {
    if (!auth.appId?.trim())
      return {
        error:
          'auth type "privy" needs appId: pass your public Privy app ID, e.g. privyAuth({ appId: "…" }).',
      };
    return {
      auth: { provider: "privy", methods: auth.methods },
      providers: {
        privy: {
          appId: auth.appId,
          appName: auth.appName,
          appLogoUrl: auth.appLogoUrl,
        },
      },
      // Privy's exchange accepts only PROD.
      widgetAuth: { mode: "provider", provider: "privy", environment: "PROD" },
    };
  }
  return {
    error: `Unknown auth type "${(auth as { type?: unknown }).type}". Use "browser_wallet" or privyAuth(…).`,
  };
}
