import type { ActionCapabilities } from "../actions";
import {
  commitCapabilities,
  type CommitCapabilities,
  type CommitRecoveryRecord,
  type CommitRecoveryStore,
} from "../commits";
import { AomiClient } from "../client";
import { createGuestSessionProvider } from "../guest-auth";
import type { AomiClientOptions } from "../types";
import { walletCapabilities } from "../wallet/capabilities";
import type { Wallets } from "../wallet/types";
import { walletUserState } from "../wallet/user-state";
import { AomiAgent } from "./agent";
import {
  createGuestAuthController,
  createOAuthAuthRuntime,
  createPassiveAuthController,
  createWalletAuthRuntime,
  type AomiAuthController,
  type AomiAuthStrategy,
} from "./auth";
import { AomiPipeline } from "./pipeline";
import { AomiCommits } from "./commits";
import { AomiWallets } from "./wallets";
import type { TransactionSafetyTransport } from "../transaction-safety";
import { AomiAccount } from "./account";
import { createPaymentClient, type PaymentTerms } from "../payment";
import { AccountCreditsTransport } from "../account/credits";

/** `baseUrl` defaults to https://aomi.chat. */
type AomiConnectionOptions = Omit<AomiClientOptions, "baseUrl"> & {
  baseUrl?: string;
  /**
   * A same-origin browser host that already confirmed a cookie session: the
   * guest then skips its own session check.
   */
  cookieSession?: () => boolean;
};

type AomiManagedAuthOptions = Omit<
  AomiConnectionOptions,
  "getAccountBearer" | "guest" | "oauth" | "x402"
> & {
  auth: AomiAuthStrategy;
};

type AomiExecutionOptions =
  | {
      /** What signs this process's commits: `viemSigner(...)`, `solanaSigner(...)`. */
      signer?: Wallets;
      /** What the signer may pay per x402 challenge; without it the signer never pays. */
      paymentTerms?: PaymentTerms;
      actions?: never;
      commits?: CommitCapabilities;
    }
  | {
      actions?: ActionCapabilities;
      signer?: never;
      paymentTerms?: never;
      commits?: CommitCapabilities;
    };

export type AomiOptions = (
  | AomiManagedAuthOptions
  | (AomiConnectionOptions & { auth?: never })
) &
  AomiExecutionOptions;

/** Where `new Aomi()` talks when no `baseUrl` is given. */
const DEFAULT_BASE_URL = "https://aomi.chat";

function memoryRecovery(): CommitRecoveryStore {
  const records = new Map<string, CommitRecoveryRecord>();
  return {
    load: (thread, commit) => records.get(`${thread}:${commit}`),
    save: (thread, commit, record) => {
      records.set(`${thread}:${commit}`, record);
    },
    remove: (thread, commit) => {
      records.delete(`${thread}:${commit}`);
    },
  };
}

/** Product-oriented SDK facade. Use `raw` for wire-close protocol control. */
export class Aomi {
  readonly raw: AomiClient;
  readonly pipeline: AomiPipeline;
  readonly agent: AomiAgent;
  /** Thread-less commits by ref (`/v1/commits/:ref`). */
  readonly commits: AomiCommits;
  /** The account's wallets and their balances (not this process's signer). */
  readonly wallets: AomiWallets;
  readonly account: AomiAccount;
  /** An Aomi Build builder's own credits (Build's GitHub session). */
  readonly builder: { credits: AccountCreditsTransport };
  readonly transactionSafety: TransactionSafetyTransport;
  readonly auth: AomiAuthController;
  readonly wallet?: Wallets;

  constructor(options: AomiOptions = {}) {
    const {
      actions,
      commits,
      signer,
      paymentTerms,
      auth,
      cookieSession,
      ...unmanagedClientOptions
    } = options;
    const wallet = signer;
    const clientOptions: AomiClientOptions = {
      baseUrl: DEFAULT_BASE_URL,
      ...unmanagedClientOptions,
    };
    const fetchImpl = clientOptions.fetch ?? globalThis.fetch.bind(globalThis);
    const paidClientOptions: AomiClientOptions = {
      ...clientOptions,
      fetch: fetchImpl,
      // A signer pays with its own wallets, within its terms; otherwise the
      // caller's x402 client.
      x402:
        (wallet && paymentTerms && createPaymentClient(wallet, paymentTerms)) ??
        clientOptions.x402,
    };

    if (
      auth &&
      (clientOptions.oauth ||
        clientOptions.getAccountBearer ||
        clientOptions.guest !== undefined)
    )
      throw new TypeError(
        "Aomi auth cannot be combined with oauth, getAccountBearer, or guest",
      );
    if (auth?.kind === "wallet") {
      const runtime = createWalletAuthRuntime({
        baseUrl: clientOptions.baseUrl,
        fetch: fetchImpl,
        strategy: auth,
      });
      this.auth = runtime.controller;
      this.raw = new AomiClient({
        ...paidClientOptions,
        getAccountBearer: runtime.bearer,
        guest: false,
      });
    } else if (auth?.kind === "bearer") {
      this.auth = createPassiveAuthController("custom");
      this.raw = new AomiClient({
        ...paidClientOptions,
        oauth: async ({ resource, scopes }) => ({
          accessToken: auth.token,
          resource,
          scopes,
          expiresAt: Number.MAX_SAFE_INTEGER,
        }),
        guest: false,
      });
    } else if (auth) {
      const runtime = createOAuthAuthRuntime({
        baseUrl: clientOptions.baseUrl,
        fetch: fetchImpl,
        strategy: auth,
      });
      this.auth = runtime.controller;
      this.raw = new AomiClient({
        ...paidClientOptions,
        oauth: runtime.tokenProvider,
        guest: false,
      });
    } else if (
      !clientOptions.oauth &&
      !clientOptions.getAccountBearer?.required &&
      clientOptions.guest !== false
    ) {
      const guest =
        typeof clientOptions.guest === "function"
          ? clientOptions.guest
          : createGuestSessionProvider({
              baseUrl: clientOptions.baseUrl,
              fetch: fetchImpl,
              getCookieSessionAvailable: cookieSession,
            });
      this.auth = createGuestAuthController(guest);
      this.raw = new AomiClient({ ...paidClientOptions, guest });
    } else {
      this.auth = createPassiveAuthController(
        clientOptions.oauth
          ? "custom"
          : clientOptions.getAccountBearer
            ? "session"
            : clientOptions.guest === false
              ? "none"
              : "custom",
      );
      this.raw = new AomiClient(paidClientOptions);
    }

    this.wallet = wallet;
    const capabilities = wallet ? walletCapabilities(wallet) : (actions ?? {});
    // A signer keeps its wallet attempts in memory, which lets browser
    // wallets send (and bundle with EIP-5792) instead of only signing.
    const commitOps =
      commits ?? (signer ? commitCapabilities(signer, memoryRecovery()) : {});
    this.pipeline = new AomiPipeline(this.raw.pipeline, this.raw, commitOps);
    this.commits = new AomiCommits(this.raw, commitOps);
    this.wallets = new AomiWallets(this.raw);
    const request = (...args: Parameters<AomiClient["requestResponse"]>) =>
      this.raw.requestResponse(...args);
    const oauthPackages =
      auth?.kind === "oauth" ||
      auth?.kind === "bearer" ||
      (clientOptions.oauth && !clientOptions.getAccountBearer?.required);
    this.account = new AomiAccount(
      request,
      oauthPackages ? "/v1/account/packages" : "/api/account/packages",
    );
    this.builder = {
      credits: new AccountCreditsTransport(request, "/v1/builder/credits"),
    };
    this.transactionSafety = this.raw.transactionSafety;
    this.agent = new AomiAgent(
      this.raw.agent,
      this.raw,
      capabilities,
      () => (wallet ? walletUserState(wallet) : undefined),
      commitOps,
    );
  }
}
