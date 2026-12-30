/**
 * The account's wallet list, agent wallets, their balances and the thread's
 * active wallet. Wallet and active-wallet shapes are the generated agent
 * API schemas; `PUT /api/thread/wallet`, `PUT /v1/account/pause-all` and the
 * routes in `./agent-wallets` are outside that spec.
 */
import { AomiApiError, apiErrorFields } from "../api-error";
import {
  asRecord,
  numberOrNull,
  responseReader,
  stringValue,
} from "../internal/record";
import { askModeOf } from "./ask-modes";
import {
  agentWalletPaths,
  parseAgentWallet,
  parseAgentWalletBalances,
  parseAgentWallets,
  type AomiAgentWallet,
  type AomiAgentWalletBalances,
  type AomiAgentWalletCreate,
  type AomiAgentWalletUpdate,
  type AomiAgentWalletVault,
  type AomiAgentWalletWithdraw,
  type AomiAgentWallets,
} from "./agent-wallets";
import {
  removeVaultRole,
  withdrawFromVault,
  type AomiVaultSigner,
  type AomiVaultWithdraw,
  type VaultStep,
} from "./agent-wallet-vault";
import type { components } from "../generated/agent-v1/types";
import type {
  AomiHttpMethod,
  AomiRequestOptions,
  AomiWalletFamily,
} from "../types";

/** `agent`: an Aomi agent wallet. `browser` / `embedded`: a linked wallet that asks in its own app. */
export type AomiAccountWalletKind = AomiAccountWallet["kind"];

/** One entry of `GET /v1/account/wallets`, in the server's fixed order. */
export type AomiAccountWallet = components["schemas"]["AccountWallet"];

/** A thread's active wallet id per family. */
export type AomiActiveWallet = components["schemas"]["ActiveWallet"];

/** `PUT /api/thread/wallet`. */
export type AomiThreadWallet = { active_wallet: AomiActiveWallet };

export const WALLET_ERROR_CODES = {
  invalidFamily: "invalid_family",
  guestAccount: "guest_account",
  agentWalletUnavailable: "agent_wallet_unavailable",
  agentWalletProviderError: "agent_wallet_provider_error",
  invalidWalletId: "invalid_wallet_id",
  walletNotFound: "wallet_not_found",
  balanceUnavailable: "balance_unavailable",
  walletSwitchPending: "wallet_switch_pending",
  walletSwitchUnavailable: "wallet_switch_unavailable",
  labelTooLong: "label_too_long",
  agentWalletNotRemovable: "agent_wallet_not_removable",
  agentWalletBusy: "agent_wallet_busy",
  threadBusy: "thread_busy",
  portalSessionRequired: "portal_session_required",
} as const;

export type AomiWalletErrorCode =
  | (typeof WALLET_ERROR_CODES)[keyof typeof WALLET_ERROR_CODES]
  | (string & {});

/** A failed wallet request. `code` is the server's `{"error":"<code>"}`. */
export class AomiWalletError extends AomiApiError {
  constructor(
    status: number,
    code: AomiWalletErrorCode,
    message: string,
    requestId?: string,
    details?: unknown,
  ) {
    super(status, code, message, undefined, requestId, details);
    this.name = "AomiWalletError";
  }
}

const { invalid, family, list, text } = responseReader("wallet");

const WALLET_REF = /^w_([1-9][0-9]*)$/;

/** `w_12` for public key id 12. */
export function walletRef(publicKeyId: string | number): string {
  const id = String(publicKeyId);
  if (!/^[1-9][0-9]*$/.test(id)) throw new TypeError(`Not a wallet id: ${id}`);
  return `w_${id}`;
}

/** The public key id inside `w_12`, or undefined for anything else. */
export function parseWalletRef(value: string): string | undefined {
  return WALLET_REF.exec(value)?.[1];
}

const walletPaths = {
  list: "/v1/account/wallets",
  pauseAll: "/v1/account/pause-all",
  threadWallet: "/api/thread/wallet",
} as const;

export type RequestResponse = (
  method: AomiHttpMethod,
  path: string,
  options?: AomiRequestOptions,
) => Promise<Response>;

/** The wallet list, agent wallets, balances and the thread switch. */
export class AccountWalletsTransport {
  constructor(private readonly requestResponse: RequestResponse) {}

  /** Every wallet the account owns, agent wallets first. */
  async listWallets(
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiAccountWallet[]> {
    const body = await this.request("GET", walletPaths.list, options);
    const wallets = asRecord(body)?.wallets;
    if (!Array.isArray(wallets)) throw invalid("wallets must be an array");
    return wallets.map(parseAccountWallet);
  }

  /** General agent wallets by default. A client that shows trading keys can list them too. */
  async agentWallets({
    signal,
    includeDelegations = false,
  }: {
    signal?: AbortSignal;
    includeDelegations?: boolean;
  } = {}): Promise<AomiAgentWallets> {
    return parseAgentWallets(
      await this.request("GET", agentWalletPaths.list, {
        signal,
        query: includeDelegations ? { include_delegations: true } : undefined,
      }),
      includeDelegations,
    );
  }

  /**
   * Create an agent wallet with both families unless `families` narrows it.
   * The portal session or an OAuth client with `aomi:act`; every connection,
   * the one that made it included, starts in its default ask mode on it.
   * With `askMode: "instant"`, show the admin the returned approvalPath.
   * Keep `id` to recover the wallet if the separate proposal fails.
   */
  async createAgentWallet({
    askMode,
    ...body
  }: AomiAgentWalletCreate): Promise<
    AomiAgentWallet & { approvalPath?: string }
  > {
    const wallet = parseAgentWallet(
      await this.request("POST", agentWalletPaths.list, { body }),
    );
    if (askMode !== "instant") return wallet;
    return { ...wallet, approvalPath: await this.requestInstant(wallet.id) };
  }

  /** Propose Instant for this OAuth connection and return the portal path for admin consent. */
  async requestInstant(walletId: string): Promise<string> {
    const path = `${agentWalletPaths.wallet(walletId)}/policy/propose`;
    const proposal = asRecord(
      await this.request("POST", path, { body: { instant_here: true } }),
    );
    const pending = asRecord(asRecord(proposal?.rules)?.pending);
    const id = stringValue(pending?.id);
    if (proposal?.status !== "waiting" || !id)
      throw invalid("expected a pending Instant approval");
    return `/policy/${encodeURIComponent(id)}`;
  }

  /**
   * Rename, pause or resume, archive or restore. An OAuth client with
   * `aomi:act` only renames and archives; the rest is the portal session's.
   * Archiving a wallet with a trade in flight answers 409 `agent_wallet_busy`.
   */
  async updateAgentWallet(
    id: string,
    update: AomiAgentWalletUpdate,
  ): Promise<AomiAgentWallet> {
    return parseAgentWallet(
      await this.request("PATCH", agentWalletPaths.wallet(id), {
        body: update,
      }),
    );
  }

  /** One family's balances per network, for withdrawing. */
  async agentWalletBalances(
    id: string,
    family: AomiWalletFamily,
    options: { signal?: AbortSignal } = {},
  ): Promise<AomiAgentWalletBalances> {
    return parseAgentWalletBalances(
      await this.request("GET", agentWalletPaths.balances(id), {
        ...options,
        query: { family },
      }),
    );
  }

  /**
   * Move funds out to `to`, even while the wallet is paused or archived. The
   * returned commit waits for approval: approve it with its `CommitHandle`.
   */
  async withdrawAgentWallet(
    id: string,
    input: AomiAgentWalletWithdraw,
  ): Promise<{ ref: string }> {
    const ref = stringValue(
      asRecord(
        await this.request("POST", agentWalletPaths.withdraw(id), {
          body: input,
        }),
      )?.ref,
    );
    if (!ref) throw invalid("withdraw must return a ref");
    return { ref };
  }

  /**
   * Take funds out of a vault to the wallet that owns it, archived or not.
   * That wallet signs and pays the network fee; answers the transaction.
   */
  async withdrawVault(
    id: string,
    input: AomiVaultWithdraw,
    signer: AomiVaultSigner,
    options: { retryDelayMs?: number } = {},
  ): Promise<{ transaction: string }> {
    return withdrawFromVault(this.vaultStep(id), input, signer, options);
  }

  /** Remove one of the agent's roles from a vault; its owner's wallet signs. */
  async removeVaultRole(
    id: string,
    input: { vault: AomiAgentWalletVault; roleId: number },
    signer: AomiVaultSigner,
    options: { retryDelayMs?: number } = {},
  ): Promise<void> {
    return removeVaultRole(this.vaultStep(id), input, signer, options);
  }

  private vaultStep(id: string): VaultStep {
    return (action, step, body) =>
      this.request("POST", agentWalletPaths.vault(id, action, step), { body });
  }

  /**
   * Pause or resume every agent wallet: none signs anything, Instant or
   * approved. Portal sessions only. The agent wallet list carries the
   * current value as `pause_all`.
   */
  async pauseAll(
    paused: boolean,
    options: { signal?: AbortSignal } = {},
  ): Promise<{ pause_all: boolean }> {
    const record = asRecord(
      await this.request("PUT", walletPaths.pauseAll, {
        ...options,
        body: { paused },
      }),
    );
    if (typeof record?.pause_all !== "boolean")
      throw invalid("pause all must carry pause_all");
    return { pause_all: record.pause_all };
  }

  /**
   * Make a wallet the thread's active one: a `w_` id for its family, or
   * `{ agent_wallet_id }` for every key of that agent wallet, all or none.
   */
  async setThreadWallet(
    threadId: string,
    wallet: string | { agent_wallet_id: string },
  ): Promise<AomiThreadWallet> {
    const body = asRecord(
      await this.request("PUT", walletPaths.threadWallet, {
        sessionId: threadId,
        body: typeof wallet === "string" ? { id: wallet } : wallet,
      }),
    );
    return { active_wallet: activeWalletOf(body?.active_wallet) ?? {} };
  }

  private request(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<unknown> {
    return walletRequest(this.requestResponse, method, path, options);
  }
}

/** One wallet or connections call: CSRF on writes, the JSON body, a typed error. */
export async function walletRequest(
  requestResponse: RequestResponse,
  method: AomiHttpMethod,
  path: string,
  options: AomiRequestOptions = {},
): Promise<unknown> {
  const headers = new Headers(options.headers);
  if (method !== "GET") headers.set("X-Aomi-CSRF", "1");
  const response = await requestResponse(method, path, { ...options, headers });
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }
  if (!response.ok) throw walletError(response.status, body);
  return body;
}

/** Typed error for a failed wallet or connections response (`{"error":"<code>"}`, `{code}` or api-server's nested shape). */
function walletError(status: number, body: unknown): AomiWalletError {
  const fields = apiErrorFields(body);
  // The portal's own account routes answer `{code, status}`.
  const code =
    fields.code ?? stringValue(asRecord(body)?.code) ?? `http_${status}`;
  return new AomiWalletError(
    status,
    code,
    fields.message ?? `Wallet request failed: ${code}`,
    fields.requestId,
    fields.details,
  );
}

/** The `active_wallet` map on an event page or user state, when present. */
export function activeWalletOf(value: unknown): AomiActiveWallet | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const active: AomiActiveWallet = {};
  for (const key of ["evm", "svm"] as const) {
    const id = stringValue(record[key]);
    if (id && parseWalletRef(id)) active[key] = id;
  }
  return active;
}

function parseAccountWallet(value: unknown): AomiAccountWallet {
  const record = asRecord(value);
  if (!record) throw invalid("wallet must be an object");
  const id = text(record.id, "wallet.id");
  if (!parseWalletRef(id)) throw invalid(`wallet.id is not a w_ id: ${id}`);
  const kind = text(record.kind, "wallet.kind");
  if (kind !== "agent" && kind !== "browser" && kind !== "embedded")
    throw invalid(`unsupported wallet kind: ${kind}`);
  return {
    id,
    kind,
    family: family(record.family),
    address: text(record.address, "wallet.address"),
    label: text(record.label, "wallet.label"),
    custom_label: stringValue(record.custom_label) ?? null,
    browser_app: stringValue(record.browser_app) ?? null,
    provider: stringValue(record.provider) ?? null,
    created_at: numberOrNull(record.created_at) ?? 0,
    agent_wallet_id: stringValue(record.agent_wallet_id) ?? null,
    maker_agent: stringValue(record.maker_agent) ?? null,
    ...(record.ask_mode === undefined
      ? {}
      : { ask_mode: askModeOf(record.ask_mode) }),
  };
}
