import { AomiError } from "./api-error";
import type { AomiClient } from "./client";

export type AomiOAuthResource =
  | `${string}/v1`
  | `${string}/v1/agent`
  | `${string}/v1/pipeline`
  | `${string}/v1/account`
  | `${string}/v1/agent/mcp`
  | `${string}/v1/pipeline/mcp`
  | `${string}/v1/apps/${string}/mcp`
  | `https://${string}/`
  | `https://${string}/pipeline`;

export type AomiOAuthTokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  resource: AomiOAuthResource;
  scopes: readonly string[];
  tokenType?: "Bearer" | "DPoP";
  dpopProof?: (input: {
    url: string;
    method: string;
    accessToken: string;
    nonce?: string;
  }) => Promise<string>;
};

export type AomiOAuthTokenRequest = {
  resource: AomiOAuthResource;
  scopes: readonly string[];
  forceRefresh?: boolean;
};

export type AomiOAuthTokenProvider = (
  request: AomiOAuthTokenRequest,
) => Promise<AomiOAuthTokenSet | null>;

export type AomiOAuthGrant = AomiOAuthTokenSet & {
  issuer: string;
  clientId: string;
  subject?: string;
  /** Canonical account verified by the browser grant manager, never a wallet address. */
  accountId?: string;
};

export type AomiOAuthGrantStore = {
  load(): Promise<readonly AomiOAuthGrant[]>;
  /** Replace the complete grant snapshot atomically. */
  save(grants: readonly AomiOAuthGrant[]): Promise<void>;
};

export type AomiOAuthGrantManager = {
  tokenProvider: AomiOAuthTokenProvider;
  put(grant: AomiOAuthGrant): Promise<void>;
  grants(): Promise<readonly AomiOAuthGrant[]>;
  revoke(resource: AomiOAuthResource): Promise<void>;
  clear(): Promise<void>;
};

export class AomiOAuthError extends AomiError {
  constructor(
    readonly code: string,
    message = code,
  ) {
    super(code, message);
    this.name = "AomiOAuthError";
  }
}

export function createMemoryOAuthGrantStore(
  initial: readonly AomiOAuthGrant[] = [],
): AomiOAuthGrantStore {
  let grants = initial.map(copyGrant);
  return {
    async load() {
      return grants.map(copyGrant);
    },
    async save(next) {
      grants = next.map(copyGrant);
    },
  };
}

/**
 * Multi-resource OAuth grant manager shared by browser, headless and CLI
 * hosts. The default store is memory-only; durable refresh-token persistence
 * exists only when a host explicitly injects a store.
 */
export function createAomiOAuthGrantManager(input: {
  issuer: string;
  clientId: string;
  subject?: string;
  /**
   * Scopes to ask for at the first sign-in, besides what the first call
   * needs, so one approval covers the app. Defaults to none extra.
   */
  scopes?: readonly string[];
  initial?: readonly AomiOAuthGrant[];
  store?: AomiOAuthGrantStore;
  acquire?: (request: AomiOAuthTokenRequest) => Promise<AomiOAuthGrant | null>;
  refresh: (
    grant: AomiOAuthGrant,
    request: AomiOAuthTokenRequest,
  ) => Promise<AomiOAuthGrant>;
  revoke?: (grant: AomiOAuthGrant) => Promise<void>;
  now?: () => number;
}): AomiOAuthGrantManager {
  const issuer = normalizeIssuer(input.issuer);
  const store = input.store ?? createMemoryOAuthGrantStore(input.initial);
  const pendingRefresh = new Map<string, Promise<AomiOAuthGrant>>();
  const pendingAcquire = new Map<string, Promise<void>>();
  const now = input.now ?? Date.now;
  let grants: AomiOAuthGrant[] = [];
  const mine = (grant: AomiOAuthGrant) =>
    normalizeIssuer(grant.issuer) === issuer &&
    grant.clientId === input.clientId &&
    grant.subject === input.subject;
  const ready = store.load().then((stored) => {
    grants = uniqueGrants([...stored, ...(input.initial ?? [])].filter(mine));
  });

  // A shared store also holds other issuers', clients' and subjects' grants,
  // and other processes write it: re-read, replace only ours, one at a time.
  let writing = Promise.resolve();
  function persist() {
    const write = async () => {
      const others = (await store.load().catch(() => [])).filter(
        (grant) => !mine(grant),
      );
      await store.save([...others, ...grants].map(copyGrant));
    };
    return (writing = writing.then(write, write));
  }

  async function put(grant: AomiOAuthGrant) {
    await ready;
    assertGrantContext(grant, issuer, input.clientId, input.subject);
    const key = grantKey(grant);
    grants = [
      ...grants.filter((candidate) => grantKey(candidate) !== key),
      copyGrant(grant),
    ];
    await persist();
  }

  const tokenProvider: AomiOAuthTokenProvider = async (asked) => {
    await ready;
    // The three REST APIs share one `/v1` sign-in; MCP keeps its own.
    const exact = bestGrant(grants, asked);
    const request = {
      ...asked,
      resource: exact?.resource ?? apiResource(asked.resource),
    };
    let grant = bestGrant(grants, request);
    // Calls that find the sign-in short at the same time share one approval.
    const inFlight = grant ? undefined : pendingAcquire.get(request.resource);
    if (inFlight) {
      await inFlight.catch(() => undefined);
      grant = bestGrant(grants, request);
    }
    if (!grant) {
      // Widen the held sign-in instead of starting another: one approval.
      const held = grants
        .filter((candidate) => candidate.resource === request.resource)
        .flatMap((candidate) => candidate.scopes);
      const acquiring = (async () => {
        const acquired = await input.acquire?.({
          ...request,
          scopes: [
            ...new Set([
              // The `/v1` sign-in asks for every configured REST scope.
              ...(new URL(request.resource).pathname === "/v1"
                ? [...(input.scopes ?? []), ...held]
                : []),
              ...request.scopes,
            ]),
          ],
        });
        if (acquired) await put(acquired);
      })();
      pendingAcquire.set(request.resource, acquiring);
      try {
        await acquiring;
      } finally {
        if (pendingAcquire.get(request.resource) === acquiring)
          pendingAcquire.delete(request.resource);
      }
      grant = bestGrant(grants, request);
      if (!grant) return null;
    }
    if (!request.forceRefresh && grant.expiresAt > now() + 30_000) {
      return copyGrant(grant);
    }
    if (!grant.refreshToken) return null;
    const key = grantKey(grant);
    const held = grant;
    let pending = pendingRefresh.get(key);
    if (!pending) {
      // Refresh the whole grant: a token for just this call's scopes would
      // replace the saved grant and cost a new sign-in for the others.
      pending = input
        .refresh(copyGrant(grant), { ...request, scopes: grant.scopes })
        .then(async (refreshed) => {
          assertGrantContext(refreshed, issuer, input.clientId, input.subject);
          assertRefreshWithinGrant(held, refreshed);
          grants = [
            ...grants.filter((candidate) => grantKey(candidate) !== key),
            copyGrant(refreshed),
          ];
          await persist();
          return refreshed;
        })
        .catch(async (error) => {
          if (oauthErrorCode(error) === "invalid_grant") {
            // Another process may have just rotated it: take its copy.
            const rotated = (await store.load().catch(() => [])).find(
              (candidate) =>
                mine(candidate) &&
                grantKey(candidate) === key &&
                candidate.refreshToken !== held.refreshToken,
            );
            grants = grants.filter((candidate) => grantKey(candidate) !== key);
            if (rotated) {
              grants.push(copyGrant(rotated));
              return rotated;
            }
            await persist();
          }
          throw error;
        })
        .finally(() => pendingRefresh.delete(key));
      pendingRefresh.set(key, pending);
    }
    return copyGrant(await pending);
  };

  return {
    tokenProvider,
    put,
    async grants() {
      await ready;
      return grants.map(copyGrant);
    },
    async revoke(resource) {
      await ready;
      const target = grants.some((grant) => grant.resource === resource)
        ? resource
        : apiResource(resource);
      const selected = grants.filter((grant) => grant.resource === target);
      for (const grant of selected) await input.revoke?.(copyGrant(grant));
      const keys = new Set(selected.map(grantKey));
      grants = grants.filter((grant) => !keys.has(grantKey(grant)));
      await persist();
    },
    async clear() {
      // Failed restoration must not prevent explicit local sign-out.
      await ready.catch(() => {});
      grants = [];
      await persist();
    },
  };
}

export function createOAuthTokenProvider(input: {
  initial?: AomiOAuthTokenSet | null;
  refresh: (
    current: AomiOAuthTokenSet,
    request: AomiOAuthTokenRequest,
  ) => Promise<AomiOAuthTokenSet>;
  now?: () => number;
}): AomiOAuthTokenProvider & {
  clear(): void;
  current(): AomiOAuthTokenSet | null;
} {
  let current = input.initial ?? null;
  let pending: Promise<AomiOAuthTokenSet> | null = null;
  const now = input.now ?? Date.now;
  const provider = async (request: AomiOAuthTokenRequest) => {
    const matches =
      current?.resource === request.resource &&
      request.scopes.every((scope) => current?.scopes.includes(scope));
    if (
      current &&
      matches &&
      !request.forceRefresh &&
      current.expiresAt > now() + 30_000
    ) {
      return current;
    }
    if (!current || !matches) return null;
    const held = current;
    pending ??= input
      .refresh(held, request)
      .then((refreshed) => {
        assertRefreshWithinGrant(held, refreshed);
        return refreshed;
      })
      .finally(() => {
        pending = null;
      });
    current = await pending;
    return current;
  };
  return Object.assign(provider, {
    clear() {
      current = null;
    },
    current: () => current,
  });
}

/**
 * `https://x/v1` for the agent, pipeline and account REST resources: Aomi's
 * one CLI and SDK sign-in. MCP resources are returned unchanged.
 */
export function apiResource(resource: AomiOAuthResource): AomiOAuthResource {
  const url = new URL(resource);
  return /^\/v1\/(agent|pipeline|account)\/?$/.test(url.pathname)
    ? (`${url.origin}/v1` as AomiOAuthResource)
    : resource;
}

function assertRefreshWithinGrant(
  held: AomiOAuthTokenSet,
  refreshed: AomiOAuthTokenSet,
) {
  if (
    refreshed.resource !== held.resource ||
    refreshed.scopes.some((scope) => !held.scopes.includes(scope))
  ) {
    throw new AomiOAuthError(
      "invalid_grant",
      "OAuth refresh attempted to expand its resource or scopes",
    );
  }
}

function bestGrant(
  grants: readonly AomiOAuthGrant[],
  request: AomiOAuthTokenRequest,
): AomiOAuthGrant | null {
  return (
    grants
      .filter(
        (grant) =>
          grant.resource === request.resource &&
          request.scopes.every((scope) => grant.scopes.includes(scope)),
      )
      .sort((left, right) => left.scopes.length - right.scopes.length)[0] ??
    null
  );
}

function grantKey(grant: AomiOAuthGrant): string {
  return [
    normalizeIssuer(grant.issuer),
    grant.clientId,
    grant.subject ?? "",
    grant.resource,
    [...new Set(grant.scopes)].sort().join(" "),
  ].join("\u0000");
}

function uniqueGrants(grants: readonly AomiOAuthGrant[]): AomiOAuthGrant[] {
  const byKey = new Map<string, AomiOAuthGrant>();
  for (const grant of grants) byKey.set(grantKey(grant), copyGrant(grant));
  return [...byKey.values()];
}

function copyGrant<T extends AomiOAuthTokenSet>(grant: T): T {
  return { ...grant, scopes: [...grant.scopes] };
}

function assertGrantContext(
  grant: AomiOAuthGrant,
  issuer: string,
  clientId: string,
  subject: string | undefined,
) {
  if (
    normalizeIssuer(grant.issuer) !== issuer ||
    grant.clientId !== clientId ||
    grant.subject !== subject
  ) {
    throw new AomiOAuthError(
      "invalid_grant",
      "OAuth grant does not belong to this issuer, client, and subject",
    );
  }
}

function normalizeIssuer(value: string): string {
  const url = new URL(value);
  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/+$/, "");
}

function oauthErrorCode(error: unknown): string | null {
  if (error instanceof AomiOAuthError) return error.code;
  if (error && typeof error === "object" && "code" in error) {
    return typeof error.code === "string" ? error.code : null;
  }
  return null;
}

export type AuthorizationPoster = <T>(
  path: string,
  body: unknown,
) => Promise<T>;

export type AomiAuthorizationPermit = {
  account: string;
  chain_type: string;
  wallet: string;
  mode: string;
  version: number;
  expiry: number;
  transaction_safety_generic?: boolean;
};

export type AomiAuthorizationChallenge = {
  permit: AomiAuthorizationPermit;
  typed_data?: unknown;
  message_base64?: string;
};

export type AomiAuthorizationState = {
  address: string;
  chain_type: string;
  signing_mode: string;
  authorization_version: number;
};

export type AomiEnsureBoundResult =
  | { status: "bound"; state: AomiAuthorizationState }
  | { status: "already_bound" };

export function posterFromClient(client: AomiClient): AuthorizationPoster {
  return (path, body) => client.request("POST", path, { body, raw: true });
}

export function authorizationChallenge(
  post: AuthorizationPoster,
  request: {
    chain_type: string;
    wallet: string;
    mode: string;
    transaction_safety_generic?: boolean;
  },
): Promise<AomiAuthorizationChallenge> {
  return post("/api/account/authorization/challenge", request);
}

export function authorizationCommit(
  post: AuthorizationPoster,
  request: {
    permit: AomiAuthorizationPermit;
    signature: string;
    signer?: string;
  },
): Promise<AomiAuthorizationState> {
  return post("/api/account/authorization/commit", request);
}

export async function ensureSvmWalletBoundVia(
  post: AuthorizationPoster,
  wallet: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
): Promise<AomiEnsureBoundResult> {
  let challenge: AomiAuthorizationChallenge;
  try {
    challenge = await authorizationChallenge(post, {
      chain_type: "svm",
      wallet,
      mode: "bind",
    });
  } catch (error) {
    if (isAlreadyBound(error)) return { status: "already_bound" };
    throw error;
  }

  if (!challenge.message_base64) {
    throw new Error("bind challenge returned no svm message payload");
  }

  const signature = await signMessage(base64ToBytes(challenge.message_base64));
  try {
    return {
      status: "bound",
      state: await authorizationCommit(post, {
        permit: challenge.permit,
        signature: bytesToBase64(signature),
      }),
    };
  } catch (error) {
    if (isAlreadyBound(error)) return { status: "already_bound" };
    throw error;
  }
}

export function ensureSvmWalletBound(
  client: AomiClient,
  wallet: string,
  signMessage: (message: Uint8Array) => Promise<Uint8Array>,
): Promise<AomiEnsureBoundResult> {
  return ensureSvmWalletBoundVia(posterFromClient(client), wallet, signMessage);
}

export function isUnboundWalletError(error: unknown): boolean {
  const text =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  return (
    text.includes("signing_unbound_wallet") ||
    text.includes("signing_svm_account_link_required_for_hosted")
  );
}

function isAlreadyBound(error: unknown): boolean {
  return error instanceof Error && error.message.includes("already_bound");
}

function base64ToBytes(value: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(value, "base64"));
  }
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  return btoa(String.fromCharCode(...bytes));
}
