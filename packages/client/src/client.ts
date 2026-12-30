import { AomiApiError, AomiError } from "./api-error";
import { SimulationApiError } from "./simulation";
import { BUILD_SCOPES, ROUTE_SCOPES } from "./generated/route-scopes";
import type {
  AomiAccountProfile,
  AomiAccountResponse,
  AgentCard,
  ThreadCatalog,
  AomiClientOptions,
  AomiClearSecretsResponse,
  AomiDeleteSecretResponse,
  AomiIngestSecretsResponse,
  AomiListSecretsResponse,
  AomiRequestOptions,
  AomiSimulateResponse,
  GetAccountBearer,
  Logger,
  AomiHttpMethod,
} from "./types";
import { normalizeAgentCard } from "./agent-card";
import type {
  PortfolioInventory,
  PortfolioInventoryQuery,
  PortfolioTokenChoice,
  PortfolioUpdate,
  PortfolioDetailsQuery,
  PortfolioDetailsResponse,
  PortfolioPositionResponse,
  PortfolioQuery,
  PortfolioResponse,
  PriceHistoryQuery,
  PriceHistoryResponse,
} from "./portfolio";
import { UserState } from "./user-state";
import { AgentApiError, AgentTransport } from "./agent/transport";
import { PipelineTransport } from "./pipeline/transport";
import { TransactionSafetyTransport } from "./transaction-safety";
import { AccountTransport } from "./account/credits";
import type {
  AomiOAuthTokenProvider,
  AomiOAuthResource,
} from "./authorization";
import {
  createGuestSessionProvider,
  type GuestSessionProvider,
} from "./guest-auth";
import { wrapFetchWithPaymentChallenges } from "./payment";

// =============================================================================
// Internal helpers
// =============================================================================

const SESSION_ID_HEADER = "X-Session-Id";
// Non-Agent control endpoints still identify their owning session with both
// headers. Agent v1 carries the session id in its resource path.
const THREAD_ID_HEADER = "X-Thread-Id";
const AGENT_KEY_HEADER = "Aomi-Agent-Key";

function joinApiPath(baseUrl: string, path: string): string {
  const normalizedBase = baseUrl === "/" ? "" : baseUrl.replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}` || normalizedPath;
}

type ApiQueryValue = string | readonly string[] | undefined;

function buildApiUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, ApiQueryValue>,
): string {
  const url = joinApiPath(baseUrl, path);
  if (!query) return url;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (typeof value === "string") {
      params.set(key, value);
    } else {
      for (const item of value) {
        params.append(key, item);
      }
    }
  }

  const queryString = params.toString();
  return queryString ? `${url}?${queryString}` : url;
}

function normalizeQuery(
  query: AomiRequestOptions["query"],
): Record<string, ApiQueryValue> | undefined {
  if (!query) return undefined;
  const normalized: Record<string, ApiQueryValue> = {};
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      normalized[key] = value.map((item) => String(item));
      continue;
    }
    normalized[key] =
      value === null || value === undefined ? undefined : String(value);
  }
  return normalized;
}

function encodeJsonBody(body: unknown): BodyInit | undefined {
  return body === undefined ? undefined : JSON.stringify(body);
}

/** The portfolio API reads at most this many wallets per request. */
const WALLETS_PER_REQUEST = 10;

function walletBatches(wallets: readonly string[]): string[][] {
  const batches: string[][] = [];
  for (let i = 0; i < wallets.length; i += WALLETS_PER_REQUEST)
    batches.push(wallets.slice(i, i + WALLETS_PER_REQUEST));
  return batches;
}

/** The joined revision keeps batch order, for `pollPortfolio` to split. */
const joinPortfolios = (
  pages: readonly PortfolioResponse[],
): PortfolioResponse => ({
  wallets: pages.flatMap((page) => page.wallets),
  revision: pages.map((page) => page.revision).join(","),
});

function withSessionHeader(sessionId: string, init?: HeadersInit): HeadersInit {
  const headers = new Headers(init);
  headers.set(SESSION_ID_HEADER, sessionId);
  headers.set(THREAD_ID_HEADER, sessionId);
  return headers;
}

export function wrapFetchWithAccountBearer(
  fetchImpl: typeof fetch,
  getAccountBearer?: GetAccountBearer,
  publicCommitAuth = false,
): typeof fetch {
  if (!getAccountBearer) return fetchImpl;

  return async (input, init) => {
    const request = input instanceof Request ? input : undefined;
    const path = new URL(String(request?.url ?? input), "http://localhost")
      .pathname;
    // Commits belong to the Agent thread principal. When public auth is
    // configured, keep its guest/OAuth identity for Commit requests too;
    // a separate additive account bearer may belong to another user. A
    // required session bearer remains the credential for all of these routes.
    if (
      !getAccountBearer.required &&
      (path === "/v1/agent" ||
        path.startsWith("/v1/agent/") ||
        path === "/v1/pipeline" ||
        path.startsWith("/v1/pipeline/") ||
        (publicCommitAuth && isCommitPath(path)))
    ) {
      return fetchImpl(request ? request.clone() : input, init);
    }
    const baseHeaders = new Headers(init?.headers ?? request?.headers);
    const fetchWithBearer = async (forceRefresh: boolean) => {
      const headers = new Headers(baseHeaders);
      // The account bearer is additive — never let a failing source break the
      // request. A throwing/absent bearer just means no Authorization header.
      let bearer: string | null | undefined;
      try {
        bearer = await getAccountBearer({ forceRefresh });
      } catch (error) {
        if (getAccountBearer.required) {
          throw error;
        }
        bearer = undefined;
      }
      if (getAccountBearer.required && !bearer)
        throw new Error("Required account session is unavailable");
      if (bearer) {
        headers.set("Authorization", `Bearer ${bearer}`);
      }
      // A Request body is single-use: hand fetch a clone so the 401 retry
      // below can still send the original body.
      return fetchImpl(request ? request.clone() : input, { ...init, headers });
    };

    const response = await fetchWithBearer(false);
    if (response.status !== 401) return response;
    return fetchWithBearer(true);
  };
}

function isCommitPath(path: string): boolean {
  return (
    path === "/api/commits" ||
    path.startsWith("/api/commits/") ||
    path.startsWith("/v1/commits/")
  );
}

export function wrapFetchWithPublicApiAuthorization(input: {
  fetch: typeof fetch;
  baseUrl: string;
  oauth?: AomiOAuthTokenProvider;
  guest?: GuestSessionProvider;
  buildApi?: URL;
}): typeof fetch {
  if (!input.oauth && !input.guest) return input.fetch;
  // Only a guest that has actually started a chat can have lost chat access.
  let acceptedWidgetGuest: string | undefined;
  return async (requestInput, init) => {
    const request = requestInput instanceof Request ? requestInput : undefined;
    const url = new URL(
      String(request?.url ?? requestInput),
      absoluteBase(input.baseUrl),
    );
    const routeUrl = new URL(url);
    if (input.buildApi) {
      const prefix = input.buildApi.pathname.replace(/\/$/, "");
      if (
        url.origin !== input.buildApi.origin ||
        !url.pathname.startsWith(prefix + "/")
      )
        throw new AomiError("wrong_environment");
      routeUrl.pathname = url.pathname.slice(prefix.length);
    }
    const policy = publicApiPolicy(
      routeUrl,
      init?.method ?? request?.method ?? "GET",
      init?.headers ?? request?.headers,
      input.buildApi ? BUILD_SCOPES : ROUTE_SCOPES,
      input.buildApi ? new URL(absoluteBase(input.baseUrl)).origin : url.origin,
    );
    if (!policy && input.buildApi) throw new AomiError("unknown_build_route");
    if (!policy) return input.fetch(requestInput, init);
    const baseHeaders = new Headers(init?.headers ?? request?.headers);
    const startingChat =
      policy.method === "POST" && url.pathname === "/v1/agent/chat";
    let widgetGuest: string | null | undefined;
    const attempt = async (forceRefresh: boolean, dpopNonce?: string) => {
      const headers = new Headers(baseHeaders);
      if (input.oauth) {
        const token = await input.oauth({
          resource: policy.resource,
          scopes: policy.scopes,
          forceRefresh,
        });
        if (!token)
          throw new AomiError(
            "insufficient_scope",
            "No OAuth grant covers this Aomi resource and scope set",
          );
        if (
          input.buildApi &&
          (!token.accessToken ||
            !(token.expiresAt > Date.now()) ||
            (token.resource !== policy.resource &&
              token.resource !== new URL(policy.resource).origin + "/v1"))
        )
          throw new AomiError(
            "invalid_token",
            "Expected an unexpired REST grant for this environment",
          );
        const tokenType = token.tokenType ?? "Bearer";
        headers.set("authorization", `${tokenType} ${token.accessToken}`);
        if (tokenType === "DPoP") {
          if (!token.dpopProof) {
            throw new Error("DPoP token provider returned no proof signer");
          }
          headers.set(
            "dpop",
            await token.dpopProof({
              url: url.toString(),
              method: policy.method,
              accessToken: token.accessToken,
              nonce: dpopNonce,
            }),
          );
        }
      } else if (input.guest) {
        if (!forceRefresh && startingChat) await input.guest.prepare?.();
        const credential = await input.guest({ forceRefresh });
        if (startingChat && credential?.startsWith("aomi_wst_"))
          widgetGuest = input.guest.getIdentity?.() ?? null;
        // A renewed guest is a different person to the backend. A chat the
        // old guest started must not continue under the new one; the caller
        // starts a fresh chat instead.
        if (
          forceRefresh &&
          input.guest.getIdentity &&
          (baseHeaders.has("x-session-id") || baseHeaders.has("x-thread-id"))
        )
          throw AgentApiError.guestIdentityChanged();
        if (credential) headers.set("authorization", `Bearer ${credential}`);
      }
      return input.fetch(request ? request.clone() : requestInput, {
        ...init,
        ...(input.buildApi && {
          redirect: "error" as const,
          credentials: "omit" as const,
        }),
        headers,
      });
    };
    const response = await attempt(false);
    if (response.ok && widgetGuest) acceptedWidgetGuest = widgetGuest;
    if (response.status !== 401 && response.status !== 403) return response;
    if (input.guest && response.status === 403) return response;
    // Agent access failures concern the Agent, not this credential. Refreshing
    // would mint a new guest identity (orphaning its threads) for nothing.
    const failure = (await response
      .clone()
      .json()
      .catch(() => null)) as { error?: unknown } | null;
    const failureCode =
      typeof failure?.error === "object" && failure.error !== null
        ? (failure.error as { code?: unknown }).code
        : failure?.error;
    if (AgentApiError.AGENT_ACCESS_CODES.some((code) => code === failureCode)) {
      return response;
    }
    // Rotating a never-accepted widget session loses the draft and spends
    // another guest sign-in on the same refusal. Preserve specific gate errors above.
    if (widgetGuest !== undefined && widgetGuest !== acceptedWidgetGuest)
      throw new AgentApiError(
        401,
        "guest_chat_denied",
        "Sign in to chat with this agent",
        false,
      );
    const dpopNonce = response.headers.get("dpop-nonce") ?? undefined;
    return attempt(!dpopNonce, dpopNonce);
  };
}

/** The OAuth resource and scopes a route needs, from the edge's own table. */
function publicApiPolicy(
  url: URL,
  method: string,
  headers?: HeadersInit,
  routes = ROUTE_SCOPES,
  origin = url.origin,
) {
  const upper = method.toUpperCase();
  const route = routes.find(
    (row) => row.path.test(url.pathname) && row.methods[upper],
  );
  if (!route) return null;
  const payment =
    route.paid && new Headers(headers).has("payment-signature")
      ? ["payments:submit"]
      : [];
  return {
    resource: `${origin}${route.resource}` as AomiOAuthResource,
    scopes: [...route.methods[upper]!.split(" "), ...payment],
    method: upper,
  };
}

export function absoluteBase(baseUrl: string): string {
  if (/^https?:\/\//.test(baseUrl)) return baseUrl;
  if (typeof location !== "undefined")
    return new URL(baseUrl, location.origin).toString();
  return "http://localhost";
}

// =============================================================================
// AomiClient
// =============================================================================

/** Best-effort `{ error }` body reader for user-facing failure messages. */
async function readErrorDetail(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { error?: unknown };
    return typeof body?.error === "string" ? body.error : null;
  } catch {
    return null;
  }
}

export function secretNamesFrom(response: AomiListSecretsResponse): string[] {
  return response.names ?? [];
}

export class AomiClient {
  readonly agent: AgentTransport;
  readonly pipeline: PipelineTransport;
  readonly account: AccountTransport;
  readonly transactionSafety: TransactionSafetyTransport;
  private readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly publicFetchImpl: typeof fetch;
  private readonly rawFetchImpl: typeof fetch;
  private readonly logger?: Logger;
  private readonly hasAccountAuth: boolean;
  private readonly guestSession?: GuestSessionProvider;

  constructor(options: AomiClientOptions) {
    // Strip trailing slash
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.hasAccountAuth = Boolean(options.getAccountBearer || options.oauth);
    this.apiKey = options.apiKey;
    const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    // Keep the caller's fetch implementation for tests and browser adapters;
    // `raw` only bypasses the payment wrapper, it must not bypass auth or the
    // configured transport itself.
    this.publicFetchImpl = fetchImpl;
    const rawFetchImpl = fetchImpl;
    const guest =
      options.oauth ||
      options.guest === false ||
      (options.getAccountBearer && options.guest === undefined)
        ? undefined
        : typeof options.guest === "function"
          ? options.guest
          : createGuestSessionProvider({
              baseUrl: this.baseUrl,
              fetch: fetchImpl,
            });
    const publicApiOauth = options.getAccountBearer?.required
      ? undefined
      : options.oauth;
    const publicApiGuest = options.getAccountBearer?.required
      ? undefined
      : guest;
    this.guestSession = publicApiGuest;
    const publicCommitAuth = Boolean(publicApiOauth || publicApiGuest);
    const authenticatedFetch = wrapFetchWithAccountBearer(
      wrapFetchWithPublicApiAuthorization({
        fetch: fetchImpl,
        baseUrl: this.baseUrl,
        oauth: publicApiOauth,
        guest: publicApiGuest,
      }),
      options.getAccountBearer,
      publicCommitAuth,
    );
    const authenticatedRawFetch = wrapFetchWithAccountBearer(
      wrapFetchWithPublicApiAuthorization({
        fetch: rawFetchImpl,
        baseUrl: this.baseUrl,
        oauth: publicApiOauth,
        guest: publicApiGuest,
      }),
      options.getAccountBearer,
      publicCommitAuth,
    );
    this.fetchImpl = options.x402
      ? wrapFetchWithPaymentChallenges(authenticatedFetch, options.x402)
      : authenticatedFetch;
    // Raw requests are used for recovery probes. Re-wrapping them in x402
    // would create a fresh proof for an idempotency key whose original proof
    // may already have settled.
    this.rawFetchImpl = authenticatedRawFetch;
    this.logger = options.logger;
    this.agent = new AgentTransport((method, path, requestOptions) =>
      this.requestResponse(method, path, requestOptions),
    );
    this.pipeline = new PipelineTransport((method, path, requestOptions) =>
      this.requestResponse(method, path, requestOptions),
    );
    this.transactionSafety = new TransactionSafetyTransport(
      (method, path, requestOptions) =>
        this.requestResponse(method, path, requestOptions),
    );
    this.account = new AccountTransport((method, path, requestOptions) =>
      this.requestResponse(method, path, requestOptions),
    );
  }

  // ===========================================================================
  // Transport
  // ===========================================================================

  /** The anonymous user behind guest requests, once the backend has named it. */
  guestIdentity(): string | null {
    return this.guestSession?.getIdentity?.() ?? null;
  }

  /** Prepare guest auth on composer interaction. Existing signed-in cookies stay intact. */
  async prepareGuestSession(): Promise<void> {
    if (this.guestSession?.prepare) await this.guestSession.prepare();
    else if (this.guestSession) await this.guestSession();
  }

  /**
   * Low-level request escape hatch for the full backend route manifest.
   * Prefer the typed helpers below for common chat/session/account flows.
   */
  async request<T = unknown>(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<T> {
    const response = await this.requestResponse(method, path, options);

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(
        `HTTP ${response.status}: ${response.statusText}${body ? `\n${body}` : ""}`,
      );
    }
    if (response.status === 204) return undefined as T;
    const contentType = response.headers.get("content-type") ?? "";
    return (
      contentType.includes("application/json")
        ? await response.json()
        : await response.text()
    ) as T;
  }

  /** Raw authenticated response transport shared by JSON, SSE, and MCP clients. */
  async requestResponse(
    method: AomiHttpMethod,
    path: string,
    options?: AomiRequestOptions,
  ): Promise<Response> {
    const url = buildApiUrl(this.baseUrl, path, normalizeQuery(options?.query));
    const headers = new Headers(options?.headers);
    if (options?.sessionId) {
      headers.set(SESSION_ID_HEADER, options.sessionId);
      headers.set(THREAD_ID_HEADER, options.sessionId);
    }
    const apiKey = options?.apiKey ?? this.apiKey;
    if (apiKey) {
      headers.set(AGENT_KEY_HEADER, apiKey);
    }
    if (options?.body !== undefined && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    const requestFetch = options?.x402
      ? wrapFetchWithPaymentChallenges(this.rawFetchImpl, options.x402)
      : options?.raw
        ? this.rawFetchImpl
        : this.fetchImpl;
    const response = await requestFetch(url, {
      method,
      headers,
      body: encodeJsonBody(options?.body),
      signal: options?.signal,
    });

    return response;
  }

  // ===========================================================================
  // Secrets
  // ===========================================================================

  /**
   * Ingest client-scoped secrets. Returns opaque `$SECRET:<name>` handles.
   *
   * There is no package scope. A hosted agent's Environment belongs to its Builder
   * and is configured in Aomi Build; a per-user copy of it was a second,
   * process-local store that answered the same handle differently depending on
   * which fleet host served the turn. The backend answers 410 to any request
   * that still carries one.
   */
  async ingestSecrets(
    sessionId: string,
    clientId: string,
    secrets: Record<string, string>,
  ): Promise<AomiIngestSecretsResponse> {
    return {
      handles: await this.account.keys.set(secrets, {
        thread: sessionId,
        clientId,
      }),
    };
  }

  /** Clear every client-scoped secret and unbind the session. */
  async clearSecrets(
    sessionId: string,
    clientId: string,
  ): Promise<AomiClearSecretsResponse> {
    await this.account.keys.clear({ thread: sessionId, clientId });
    return { cleared: true };
  }

  /** Remove a single named client-scoped secret. */
  async deleteSecret(
    sessionId: string,
    clientId: string,
    name: string,
  ): Promise<AomiDeleteSecretResponse> {
    return {
      deleted: await this.account.keys.remove(name, {
        thread: sessionId,
        clientId,
      }),
    };
  }

  /**
   * List the stored secret NAMES for this client — never values. Pass the
   * client_id so the read finds the vault even after a backend restart lost
   * the session→client binding.
   */
  async listSecrets(
    sessionId: string,
    clientId?: string,
  ): Promise<AomiListSecretsResponse> {
    return {
      names: await this.account.keys.list({
        thread: sessionId,
        clientId: clientId?.trim() || undefined,
      }),
    };
  }

  /** Credential-free projection suitable for shared caching and public
   * persistence: models, listed packages, or public guest questions. */
  async getPublicCatalog<T = unknown>(
    kind: "models" | "packages" | "onboarding",
    options?: { signal?: AbortSignal },
  ): Promise<T> {
    const url = buildApiUrl(
      this.baseUrl,
      kind === "onboarding" ? "/api/onboarding" : `/api/public/catalog/${kind}`,
    );
    const response = await this.publicFetchImpl(url, {
      method: "GET",
      credentials: "omit",
      headers: { accept: "application/json" },
      signal: options?.signal,
    });
    if (!response.ok)
      throw new Error(`Public catalog request failed: HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  /**
   * `/api/tokens/search`: tokens matching `q` (a symbol, name or address),
   * on `chain` (CAIP-2) when given. The raw JSON; the composer's "$" picker
   * reads its `results`.
   */
  async searchTokens(
    params: { q: string; chain?: string; limit?: number },
    options: { signal?: AbortSignal } = {},
  ): Promise<unknown> {
    return this.request("GET", "/api/tokens/search", {
      query: params,
      signal: options.signal,
    });
  }

  /** `GET /v1/portfolio`: each wallet's tokens and positions, stored first. */
  async getPortfolio(
    query: PortfolioQuery,
    options: { signal?: AbortSignal } = {},
  ): Promise<PortfolioResponse> {
    const read = (wallets: readonly string[]) =>
      this.request<PortfolioResponse>("GET", "/v1/portfolio", {
        query: {
          wallets: wallets.join(","),
          ...(query.full ? { full: "1" } : {}),
          ...(query.stored ? { stored: "1" } : {}),
          ...(query.confirmed ? { confirmed: "1" } : {}),
        },
        signal: options.signal,
      });
    const batches = walletBatches(query.wallets);
    if (query.stored || batches.length === 1)
      return joinPortfolios(await Promise.all(batches.map(read)));

    // Refresh one batch at a time to bound provider load. A failed batch
    // still lets the later ones refresh before the read rejects.
    const failures: unknown[] = [];
    for (const wallets of batches) {
      options.signal?.throwIfAborted();
      await read(wallets).catch((error) => failures.push(error));
    }
    if (failures.length) throw failures[0];
    // Discovery kept going behind the first batches, so answer from storage.
    return this.getPortfolio({ wallets: query.wallets, stored: true }, options);
  }

  /** Check stored balances, quotes and scan progress without starting a refresh. */
  async pollPortfolio(
    wallets: readonly string[],
    revision: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<PortfolioUpdate> {
    const revisions = revision.split(",");
    const batches = walletBatches(wallets);
    const updates = await Promise.all(
      batches.map((wallets, i) =>
        this.request<PortfolioUpdate>("GET", "/v1/portfolio", {
          query: {
            wallets: wallets.join(","),
            stored: "1",
            revision: revisions[i],
          },
          signal: options.signal,
        }),
      ),
    );
    // A revision of more or fewer batches describes another set of wallets.
    if (
      revisions.length === batches.length &&
      updates.every((update) => "unchanged" in update)
    )
      return { unchanged: true, revision };
    // One changed batch needs the others' wallets to make a whole snapshot.
    return joinPortfolios(
      await Promise.all(
        updates.map((update, i) =>
          "unchanged" in update
            ? this.getPortfolio({ wallets: batches[i]!, stored: true }, options)
            : update,
        ),
      ),
    );
  }

  /** Search the stored inventory before pagination. */
  async getPortfolioTokens(
    query: PortfolioInventoryQuery,
    options: { signal?: AbortSignal } = {},
  ): Promise<PortfolioInventory> {
    // One page runs across the batches: each skips the rows counted before it
    // and fills what is left.
    const inventory: PortfolioInventory = { rows: [], total: 0 };
    for (const wallets of walletBatches(query.wallets)) {
      const left = Math.min(query.limit, 100) - inventory.rows.length;
      const page = await this.request<PortfolioInventory>(
        "GET",
        "/v1/portfolio/tokens",
        {
          query: {
            ...query,
            wallets: wallets.join(","),
            offset: Math.max(0, query.offset - inventory.total),
            // A full page still needs the later totals. The API takes 1 to 100.
            limit: Math.max(1, left),
          },
          signal: options.signal,
        },
      );
      inventory.rows.push(...page.rows.slice(0, left));
      inventory.total += page.total;
    }
    return inventory;
  }

  /** Set or clear this account's display choice for one deployment. */
  async setPortfolioTokenChoice(
    chain: string,
    address: string,
    choice: PortfolioTokenChoice,
  ): Promise<void> {
    await this.request("POST", "/v1/portfolio/token-choice", {
      body: { chain, address, choice },
    });
  }

  /** `GET /v1/portfolio/position`: one stored position by key, valued now. */
  async getPortfolioPosition(
    key: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<PortfolioPositionResponse> {
    return this.request<PortfolioPositionResponse>(
      "GET",
      "/v1/portfolio/position",
      { query: { key }, signal: options.signal },
    );
  }

  /** `GET /v1/portfolio/position/details`: what a position earns over `span`
   * and who runs it. */
  async getPortfolioPositionDetails(
    query: PortfolioDetailsQuery,
    options: { signal?: AbortSignal } = {},
  ): Promise<PortfolioDetailsResponse> {
    return this.request<PortfolioDetailsResponse>(
      "GET",
      "/v1/portfolio/position/details",
      { query: { key: query.key, span: query.span }, signal: options.signal },
    );
  }

  /** `GET /v1/prices/history`: one asset's USD price over `span`; 404 when
   * the asset has no price. */
  async getPriceHistory(
    query: PriceHistoryQuery,
    options: { signal?: AbortSignal } = {},
  ): Promise<PriceHistoryResponse> {
    return this.request<PriceHistoryResponse>("GET", "/v1/prices/history", {
      query: { asset: query.asset, span: query.span },
      signal: options.signal,
    });
  }

  // ===========================================================================
  // Control API
  // ===========================================================================

  /** The thread's Library rows, with this account's effective state. */
  async listCatalog(
    sessionId: string,
    options: { signal?: AbortSignal; apiKey?: string } = {},
  ): Promise<ThreadCatalog> {
    return this.request<ThreadCatalog>("GET", "/api/thread/catalog", {
      sessionId,
      apiKey: options.apiKey,
      signal: options.signal,
    });
  }

  /** Resolve the one live agent an explicit key opens, without ambient credentials. */
  async resolveAgentKey(
    agentKey: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<AgentCard> {
    const response = await this.publicFetchImpl(
      buildApiUrl(this.baseUrl, "/api/agents/resolve"),
      { headers: { [AGENT_KEY_HEADER]: agentKey }, signal: options.signal },
    );
    if (!response.ok)
      throw new AomiApiError(
        response.status,
        "agent_key_unresolved",
        `Failed to resolve the agent key: HTTP ${response.status}`,
      );
    const card = normalizeAgentCard(await response.json());
    if (!card) throw new TypeError("Invalid agent card");
    return card;
  }

  /**
   * Fetch the account bound to the authenticated request (resolved from the
   * account bearer). Returns `null` when the session is not bound to a real
   * user — the backend answers `/api/account` with HTTP 400 for
   * anonymous sessions, which is the normal "no bearer / not logged in" case
   * rather than an error.
   */
  async fetchAccountProfile(
    sessionId: string,
  ): Promise<AomiAccountProfile | null> {
    const url = buildApiUrl(this.baseUrl, "/api/account");
    const response = await this.rawFetchImpl(url, {
      headers: withSessionHeader(sessionId),
    });

    if (
      response.status === 400 ||
      response.status === 401 ||
      response.status === 403
    ) {
      return null;
    }
    if (!response.ok) {
      throw new Error(
        `Failed to fetch account profile: HTTP ${response.status}`,
      );
    }

    return (await response.json()) as AomiAccountProfile;
  }

  /** Apply the account's current signing route to a UserState. Sends no
   * longer call this: the backend applies the same default server-side.
   * Re-reads policy on each call; mode changes and revocations must not be
   * hidden behind a session-long account cache.
   */
  async prepareUserState(
    sessionId: string,
    state: UserState,
  ): Promise<UserState> {
    if (!this.hasAccountAuth || (!state.evm?.address && !state.svm?.address))
      return state;
    const profile = await this.fetchAccountProfile(sessionId);
    return profile ? UserState.route(state, profile) : state;
  }

  /**
   * Fetch the full account for the authenticated request. Throws on any
   * non-OK response; use `fetchAccountProfile` for the null-on-anonymous
   * variant.
   */
  async getAccount(sessionId: string): Promise<AomiAccountResponse> {
    const url = buildApiUrl(this.baseUrl, "/api/account");
    const response = await this.fetchImpl(url, {
      headers: withSessionHeader(sessionId),
    });

    if (!response.ok) {
      throw new AomiApiError(
        response.status,
        "account_request_failed",
        `Failed to fetch account: HTTP ${response.status}`,
      );
    }

    return (await response.json()) as AomiAccountResponse;
  }

  /**
   * Get available models.
   */
  async getModels(
    sessionId: string,
    options?: {
      signal?: AbortSignal;
      apiKey?: string;
    },
  ): Promise<string[]> {
    const url = buildApiUrl(this.baseUrl, "/api/thread/models");
    const apiKey = options?.apiKey ?? this.apiKey;
    const headers = new Headers(withSessionHeader(sessionId));
    if (apiKey) {
      headers.set(AGENT_KEY_HEADER, apiKey);
    }

    const response = await this.rawFetchImpl(url, {
      headers,
      signal: options?.signal,
    });

    if (!response.ok) {
      throw new Error(`Failed to get models: HTTP ${response.status}`);
    }

    return (await response.json()) as string[];
  }

  /**
   * Set the model for a session.
   */
  async setModel(
    sessionId: string,
    rig: string,
    options?: {
      /** `publisher/name`; none is `aomi/main`. */
      agent?: string;
      apiKey?: string;
      clientId?: string;
    },
  ): Promise<{
    success: boolean;
    rig: string;
    baml: string;
    created: boolean;
  }> {
    const apiKey = options?.apiKey ?? this.apiKey;
    const url = buildApiUrl(this.baseUrl, "/api/thread/model", {
      rig,
      agent: options?.agent,
      client_id: options?.clientId,
    });

    const headers = new Headers(withSessionHeader(sessionId));
    if (apiKey) {
      headers.set(AGENT_KEY_HEADER, apiKey);
    }

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers,
    });

    if (!response.ok) {
      throw new Error(`Failed to set model: HTTP ${response.status}`);
    }

    return (await response.json()) as {
      success: boolean;
      rig: string;
      baml: string;
      created: boolean;
    };
  }

  // ===========================================================================
  // Batch Simulation
  // ===========================================================================

  /**
   * Simulate transactions as an atomic batch.
   * Each tx sees state changes from previous txs (e.g., approve → swap).
   * Sends full tx payloads — the backend does not look up by ID.
   */
  async simulateBatch(
    sessionId: string,
    transactions: Array<{
      to: string;
      value?: string;
      data?: string;
      label?: string;
      chain_id?: number;
      chainId?: number;
    }>,
    options?: { from?: string; chainId?: number },
  ): Promise<AomiSimulateResponse> {
    const url = joinApiPath(this.baseUrl, "/api/exec/simulate");
    const headers = new Headers(
      withSessionHeader(sessionId, { "Content-Type": "application/json" }),
    );
    if (this.apiKey) {
      headers.set(AGENT_KEY_HEADER, this.apiKey);
    }

    const normalizedTransactions = transactions.map((transaction) => ({
      to: transaction.to,
      value: transaction.value,
      data: transaction.data,
      label: transaction.label,
      chain_id: transaction.chain_id ?? transaction.chainId ?? options?.chainId,
    }));

    const payload = {
      transactions: normalizedTransactions,
      from: options?.from,
      chain_id: options?.chainId,
    };

    const response = await this.fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const detail = body?.error;
      throw new SimulationApiError(
        response.status,
        detail &&
          typeof detail.code === "string" &&
          typeof detail.message === "string" &&
          Array.isArray(detail.partial?.contexts) &&
          Array.isArray(detail.partial?.steps)
          ? detail
          : undefined,
      );
    }

    return (await response.json()) as AomiSimulateResponse;
  }
}
