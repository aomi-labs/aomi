import { AomiError } from "../api-error";
import { AccountTransport } from "../account/credits";
import type {
  AccountGraphLinkedAccount,
  AccountGraphResponse,
} from "../account/graph";
import {
  agentWalletKeys,
  type AomiAgentWallet,
  type AomiAgentWalletBalances,
} from "../account/agent-wallets";
import {
  AccountWalletsTransport,
  type AomiAccountWallet,
  type AomiThreadWallet,
} from "../account/wallets";
import {
  TransactionSafetyTransport,
  type TransactionSafetyMode,
  type TransactionSafetyPolicy,
} from "../transaction-safety";
import type {
  AomiHttpMethod,
  AomiPackage,
  AomiPackageCatalog,
  AomiPackageSecretStatus,
  AomiRequestOptions,
} from "../types";

type RequestResponse = (
  method: AomiHttpMethod,
  path: string,
  options?: AomiRequestOptions,
) => Promise<Response>;

/** One page of priced usage, newest first. */
export type AomiAccountStatement = {
  entries: unknown[];
  next_cursor: string | null;
};

/** The account's wallets: every one the model can use, agent wallets first. */
export class AomiAccountWallets extends AccountWalletsTransport {
  list(options: { signal?: AbortSignal } = {}): Promise<AomiAccountWallet[]> {
    return this.listWallets(options);
  }

  /**
   * Make `wallet` the one `thread` trades with: a `w_` id for its family, or
   * an agent wallet for each family it has a key for. For a thread that has
   * not started yet, `aomi.agent.thread(id, { wallet })` instead.
   */
  async use(
    wallet: string | AomiAgentWallet,
    options: { thread: string },
  ): Promise<AomiThreadWallet> {
    const ids =
      typeof wallet === "string"
        ? [wallet]
        : Object.values(agentWalletKeys(wallet));
    if (!ids.length)
      throw new AomiError(
        "agent_wallet_provisioning",
        "The agent wallet has no key yet; list it again in a moment",
      );
    let switched: AomiThreadWallet = { active_wallet: {} };
    for (const id of ids)
      switched = await this.setThreadWallet(options.thread, id);
    return switched;
  }

  /** An agent wallet's balances per network (`id` from `list()`). */
  async balance(id: string): Promise<AomiAgentWalletBalances> {
    const wallet = (await this.listWallets()).find((entry) => entry.id === id);
    if (!wallet?.agent_wallet_id)
      throw new AomiError(
        "not_agent_wallet",
        `${id} is not an agent wallet; only agent wallets have balances here`,
      );
    return this.agentWalletBalances(wallet.agent_wallet_id, wallet.family);
  }
}

type AccountRequest = <T>(path: string, init: RequestInit) => Promise<T>;

/**
 * The Library: every listed package with a live release and this account's
 * effective state for the thread's agent, the person's on/off choice, and the
 * person's own keys for a package's slots (status only, never values). A write
 * with `account`, the id of the account it is for, is a 409 `account_changed`
 * once the request is signed in as any other.
 */
export class AomiAccountPackages {
  constructor(
    private readonly request: AccountRequest,
    private readonly basePath:
      | "/api/account/packages"
      | "/v1/account/packages" = "/api/account/packages",
  ) {}

  private packagePath(packageId: number) {
    return `${this.basePath}/${encodeURIComponent(String(packageId))}`;
  }

  private secretPath(packageId: number, slot: string) {
    return `${this.packagePath(packageId)}/secrets/${encodeURIComponent(slot)}`;
  }

  /** The rows for `threadId`'s agent, or for `aomi/main` without a thread. */
  list(
    options: { threadId?: string; signal?: AbortSignal } = {},
  ): Promise<AomiPackageCatalog> {
    return this.request(`${this.basePath}${packageQuery(options)}`, {
      method: "GET",
      signal: options.signal,
    });
  }

  /**
   * Add a private package with its access code. A verified one comes back
   * on; an unverified one stays off until switched on. An unknown or revoked
   * code is a 404 `code_invalid`.
   * The code is sent once and never kept.
   */
  activate(
    code: string,
    options: { account?: string } = {},
  ): Promise<AomiPackage> {
    return this.request(`${this.basePath}/activate${packageQuery(options)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
  }

  /** Take out a package the account added with a code (`removable`): its
   * access and saved secrets end and it is off, and the same code adds it again
   * unless the owner revoked it. 404 for any other package. Needs
   * `account:packages:write` and `account:credentials:write`. */
  remove(
    packageId: number,
    options: { account?: string } = {},
  ): Promise<{ removed: true }> {
    return this.request(
      `${this.packagePath(packageId)}${packageQuery(options)}`,
      {
        method: "DELETE",
      },
    );
  }

  /** Switch a package on or off in `threadId`'s chat, as `list` reads it.
   * 409: an agent-listed package refuses off (`agent_listed`), an
   * unavailable one refuses on (`not_listed_by_agent`). */
  setChoice(
    packageId: number,
    enabled: boolean,
    options: {
      threadId?: string;
      account?: string;
      /** The person accepted the warning an unverified package shows. */
      accept?: boolean;
    } = {},
  ): Promise<AomiPackage> {
    return this.request(
      `${this.packagePath(packageId)}/choice${packageQuery(options)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, accept: options.accept }),
      },
    );
  }

  /** Drop the person's choice; the row goes back to its default. */
  clearChoice(
    packageId: number,
    options: { threadId?: string; account?: string } = {},
  ): Promise<AomiPackage> {
    return this.request(
      `${this.packagePath(packageId)}/choice${packageQuery(options)}`,
      {
        method: "DELETE",
      },
    );
  }

  /** Store the person's own value for a `person` slot of the live release. */
  setSecret(
    packageId: number,
    slot: string,
    value: string,
    options: { account?: string } = {},
  ): Promise<AomiPackageSecretStatus> {
    return this.request(
      `${this.secretPath(packageId, slot)}${packageQuery(options)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ value }),
      },
    );
  }

  clearSecret(
    packageId: number,
    slot: string,
    options: { account?: string } = {},
  ): Promise<AomiPackageSecretStatus> {
    return this.request(
      `${this.secretPath(packageId, slot)}${packageQuery(options)}`,
      { method: "DELETE" },
    );
  }
}

/** `?thread_id=` names the chat whose agent decides; none is `aomi/main`. */
const packageQuery = (options: { threadId?: string; account?: string }) => {
  const query = [
    ["thread_id", options.threadId],
    ["account", options.account],
  ].flatMap(([key, value]) =>
    value ? [`${key}=${encodeURIComponent(value)}`] : [],
  );
  return query.length ? `?${query.join("&")}` : "";
};

/** Transaction safety, for the account or one thread. */
export class AomiGuard {
  constructor(private readonly transport: TransactionSafetyTransport) {}

  get(options: { thread?: string } = {}): Promise<TransactionSafetyPolicy> {
    return options.thread
      ? this.transport.getThread(options.thread)
      : this.transport.getAccountDefault();
  }

  /**
   * Set the mode at `revision`, or at the current one. A stale `revision`
   * fails instead of overwriting a change made elsewhere. Account defaults
   * cannot be `yolo`.
   */
  async set(input: {
    mode: TransactionSafetyMode;
    thread?: string;
    revision?: number;
  }): Promise<TransactionSafetyPolicy> {
    const { mode } = input;
    const revision = input.revision ?? (await this.get(input)).revision;
    if (input.thread)
      return this.transport.setThread(input.thread, mode, revision);
    if (mode === "yolo")
      throw new AomiError(
        "invalid_mode",
        "The account default cannot be yolo; set it on a thread",
      );
    return this.transport.setAccountDefault(mode, revision);
  }
}

/**
 * `aomi.account`: the signed-in account. Everything here is `/v1`. Profile,
 * logins and merge need a portal or CLI sign-in; OAuth agents get 401 there.
 */
export class AomiAccount extends AccountTransport {
  declare readonly wallets: AomiAccountWallets;
  readonly packages: AomiAccountPackages;
  readonly guard: AomiGuard;
  /** The sign-in methods linked to the account. */
  readonly logins: {
    list(): Promise<AccountGraphLinkedAccount[]>;
    /** Link a wallet by its signed SIWE message (nonce from `getWalletLinkNonce`).
     * A wallet of another account fails with `account_merge_available`;
     * the error's `mergeOffer` carries the ticket for `merge()`. */
    link: AccountTransport["linkWallet"];
    remove(id: string): Promise<unknown>;
  };

  constructor(
    requestResponse: RequestResponse,
    packagesPath?: "/api/account/packages" | "/v1/account/packages",
  ) {
    super(requestResponse);
    this.wallets = new AomiAccountWallets(requestResponse);
    this.packages = new AomiAccountPackages(
      (path, init) => this.request(path, init),
      packagesPath,
    );
    this.guard = new AomiGuard(new TransactionSafetyTransport(requestResponse));
    this.logins = {
      list: async () => (await this.getAccount()).linkedAccounts,
      link: (body) => this.linkWallet(body),
      remove: (id) => this.unlinkIdentity(id),
    };
  }

  me(): Promise<AccountGraphResponse> {
    return this.getAccount();
  }

  statement({
    signal,
    ...options
  }: {
    limit?: number;
    cursor?: string;
    from?: number;
    to?: number;
    signal?: AbortSignal;
  } = {}): Promise<AomiAccountStatement> {
    const query = new URLSearchParams(
      Object.entries(options).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, String(value)]],
      ),
    ).toString();
    return this.request(`/v1/account/statement${query ? `?${query}` : ""}`, {
      method: "GET",
      signal,
    });
  }

  /** Sign this browser in to the other account (a merge offer's ticket) instead of merging. */
  async switchTo(ticket: string): Promise<void> {
    await this.request("/v1/account/merge/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
    });
  }

  /** Move the other account (from a merge offer's ticket) into this one. */
  merge(ticket: string): Promise<{
    moved: { chats: number; wallets: number };
    account: AccountGraphResponse;
  }> {
    return this.request("/v1/account/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket }),
    });
  }
}
