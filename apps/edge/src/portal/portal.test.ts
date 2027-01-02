// @vitest-environment node
import {
  calculateJwkThumbprint,
  decodeJwt,
  exportJWK,
  generateKeyPair,
  importSPKI,
  jwtVerify,
  SignJWT,
  type JWK,
  type KeyLike,
} from "jose";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { POSTHOG_HOST } from "../kernel/posthog";
import type { EdgeEnv } from "../env";
import { handleRequest } from "../handler";
import { resetEdgeServices } from "../identity";
import type { FetchLike } from "../kernel/proxy";
import { resetJwksCache } from "./jwks";
import { portalContext } from "./context";

// The account layer, faked in-process: who a cookie, session bearer or widget
// session belongs to, which partner widget a client registered, and the keys.
const account = vi.hoisted(() => ({
  lookups: 0,
  accountOverride: null as string | null,
  /** How many of the next session lookups fail. */
  failedLookups: 0,
  /** How long ago every session signed in; `null` leaves the creation time out. */
  sessionAgeMs: 0 as number | null,
}));
vi.mock("../auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../auth/server")>()),
  authServer: () => ({
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        account.lookups += 1;
        if (account.failedLookups > 0) {
          account.failedLookups -= 1;
          throw new Error("database unavailable");
        }
        const authorization = headers.get("authorization");
        const name = authorization
          ? authorization.slice("Bearer ".length)
          : /session=(\w+)/.exec(headers.get("cookie") ?? "")?.[1];
        const session = name ? SESSIONS[name] : undefined;
        if (!session) return null;
        const createdAt =
          account.sessionAgeMs === null
            ? undefined
            : new Date(Date.now() - account.sessionAgeMs);
        return {
          user: { id: `ba-${name}`, isAnonymous: session.guest },
          session: { token: `t-${name}`, createdAt },
        };
      },
    },
    handler: async () => Response.json(portalKey.jwks),
  }),
}));
vi.mock("@aomi-labs/account/account", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/account")>()),
  getOrCreateAomiUserForBetterAuthSession: async ({
    betterAuthUserId,
  }: {
    betterAuthUserId: string;
  }) => ({
    id: account.accountOverride ?? SESSIONS[betterAuthUserId.slice(3)]!.sub,
  }),
}));
vi.mock("@aomi-labs/account/widget-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/widget-auth")>()),
  resolveWidgetSession: async ({ request }: { request: Request }) => {
    account.lookups += 1;
    const widget =
      WIDGETS[
        (request.headers.get("authorization") ?? "").slice("Bearer ".length)
      ];
    if (
      !widget ||
      widget.origin !== request.headers.get("origin") ||
      (widget.expiresAt ?? 2e9) * 1000 < Date.now()
    )
      return null;
    return {
      userId: widget.sub,
      origin: widget.origin,
      authMethod: widget.guest ? "anonymous" : "siwe",
      expiresAt: widget.expiresAt ?? 1_900_000_000,
    };
  },
}));
vi.mock("@aomi-labs/account/better-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/better-auth")>()),
  readManagedOAuthClient: async (clientId: string) =>
    clientId === "client-1"
      ? { clientClass: "partner_widget", disabled: false, origins: [PARTNER] }
      : null,
}));

vi.mock("@better-auth/oauth-provider/resource-client", () => ({
  oauthProviderResourceClient: () => ({
    getActions: () => ({
      getProtectedResourceMetadata: async (
        overrides: Record<string, unknown>,
      ) => overrides,
    }),
  }),
}));

const PORTAL = "https://portal.example";
const UPSTREAM = "https://portal-vercel.example";
var PARTNER = "https://partner.example";
const AGENT = "https://agent.example";
const PAYMENT = "https://payment.example";
const BACKEND = "https://backend.example";
const MANAGER = "https://manager.example";
const ISSUER = `${PORTAL}/api/auth`;

const DEV_PRIVATE_KEY = [
  "-----BEGIN PRIVATE KEY-----",
  "MC4CAQAwBQYDK2VwBCIEIAJez/5pUy9hG5xNVsHP+4GQ6ZgxHDdzFoZ2GwvkHgx/",
  "-----END PRIVATE KEY-----",
].join("\n");
const DEV_PUBLIC_KEY = [
  "-----BEGIN PUBLIC KEY-----",
  "MCowBQYDK2VwAyEAuqXC9aHQt49M938ZGYqDBCvqJn6PZP0GzPArcG9eCCw=",
  "-----END PUBLIC KEY-----",
].join("\n");

const env: EdgeEnv = {
  PORTAL_HOSTS: "portal.example",
  PORTAL_UPSTREAM_ORIGIN: UPSTREAM,
  API_SERVER_ORIGIN: AGENT,
  PAYMENT_ORIGIN: PAYMENT,
  BACKEND_ORIGINS: BACKEND,
  EDGE_TOPOLOGY: "default",
  EDGE_SERVICE_PRIVATE_KEY: DEV_PRIVATE_KEY,
};

// The portal's Better Auth signing key, as its JWKS publishes it.
var portalKey: { privateKey: KeyLike; jwks: { keys: JWK[] } };
let edgePublicKey: KeyLike;

var SESSIONS: Record<string, { sub: string; guest: boolean }> = {
  user: { sub: "acct-user", guest: false },
  guest: { sub: "acct-guest", guest: true },
};
var WIDGETS: Record<
  string,
  { sub: string; origin: string; guest: boolean; expiresAt?: number }
> = {
  aomi_wst_user: { sub: "acct-widget", origin: PARTNER, guest: false },
  aomi_wst_guest: { sub: "acct-widget-guest", origin: PARTNER, guest: true },
  // A session the portal still describes but whose own lifetime has ended.
  aomi_wst_stale: {
    sub: "acct-widget-stale",
    origin: PARTNER,
    guest: true,
    expiresAt: 1_700_000_000,
  },
};

async function signPortal(
  claims: Record<string, unknown>,
  options: { aud: string; exp?: number } = { aud: "aomi-edge" },
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ ...claims })
    .setProtectedHeader({ alg: "EdDSA", kid: "portal-1" })
    .setIssuer(ISSUER)
    .setAudience(options.aud)
    .setIssuedAt(now)
    .setExpirationTime(options.exp ?? now + 300)
    .sign(portalKey.privateKey);
}

async function oauthToken(input: {
  sub: string;
  guest?: boolean;
  scope: string;
  aud: string;
  client_id?: string;
  cnf?: { jkt: string };
  budget?: unknown;
}) {
  return signPortal(
    {
      ...(input.budget ? { "https://aomi.dev/grant_budget": input.budget } : {}),
      sub: input.sub,
      scope: input.scope,
      client_id: input.client_id ?? "client-1",
      jti: "grant-1",
      "https://aomi.dev/canonical_user_id": `acct-${input.sub}`,
      "https://aomi.dev/principal_class": input.guest ? "guest" : "user",
      ...(input.cnf ? { cnf: input.cnf } : {}),
    },
    { aud: input.aud },
  );
}

type Seen = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
};
let seen: Seen[];
/** What api-server's MCP answers instead of an echo, when a test sets it. */
let mcpReply: ((message: { id?: unknown; params?: { name?: string } }) => unknown) | null;
/** The backend redirects its public package feed. */
let redirectPackages = false;

function echo(request: Request, body: string, tag: string): Response {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => (headers[name] = value));
  const record = { url: request.url, method: request.method, headers, body };
  seen.push(record);
  return Response.json(
    { tag, ...record },
    { headers: { "x-request-id": "rid-1", "set-cookie": "nope=1" } },
  );
}

/** The portal upstream (Vercel), the agent API, the payment service and the backend, faked. */
const world: FetchLike = async (request) => {
  const url = new URL(request.url);
  const body =
    request.method === "GET" || request.method === "HEAD"
      ? ""
      : await request.text();
  if (url.origin === POSTHOG_HOST) return echo(request, body, "analytics");
  if (url.origin === UPSTREAM) {
    return echo(request, body, "vercel");
  }
  if (url.origin === AGENT && url.pathname === "/v1/mcp" && mcpReply) {
    echo(request, body, "agent");
    return Response.json(mcpReply(JSON.parse(body)));
  }
  if (url.origin === AGENT) {
    const response = echo(request, body, "agent");
    if (url.pathname === "/v1/mcp") response.headers.set("mcp-protocol-version", "2026-07-28");
    return response;
  }
  if (url.origin === MANAGER) return echo(request, body, "manager");
  if (url.origin === PAYMENT) return echo(request, body, "payment");
  if (url.origin === MANAGER) return echo(request, body, "manager");
  if (url.origin === BACKEND) {
    if (url.pathname === "/api/packages/acme%2Ffeed/icon" || url.pathname === "/api/tokens/usdc/icon") {
      echo(request, body, "backend");
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: {
          "content-type": "image/png",
          "cache-control": "public, max-age=300",
          "x-content-type-options": "nosniff",
          "set-cookie": "nope=1",
        },
      });
    }
    if (url.pathname === "/api/thread/models")
      return Response.json(["gpt", 3, "claude"]);
    if (url.pathname === "/api/catalog/packages" && redirectPackages)
      return new Response(null, {
        status: 302,
        headers: { location: `${BACKEND}/elsewhere` },
      });
    if (url.pathname === "/api/catalog/packages")
      return Response.json({
        packages: [
          {
            id: "aomi/defillama",
            display_name: "DefiLlama",
            description: "Prices",
            icon_url: "/api/packages/aomi%2Fdefillama/icon",
            chains: ["ethereum", "base"],
            tags: ["data"],
            tool_count: 5,
            verified: true,
            skills: [
              { id: "yields", description: "Pool yields", path: "x.md" },
            ],
            enabled: true,
            slots: [{ name: "KEY" }],
          },
          { display_name: "No id" },
        ],
      });
    return echo(request, body, "backend");
  }
  return new Response("unexpected origin", { status: 599 });
};

function portal(
  path: string,
  init: RequestInit & { origin?: string; env?: Partial<EdgeEnv> } = {},
) {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set("origin", init.origin);
  return handleRequest(
    new Request(`${PORTAL}${path}`, { ...init, headers }),
    { ...env, ...init.env },
    world,
  );
}

async function upstreamBearer(record: Seen) {
  const token = record.headers.authorization?.replace(/^Bearer /, "") ?? "";
  const { payload, protectedHeader } = await jwtVerify(token, edgePublicKey, {
    issuer: "aomi-edge",
  });
  return { payload, kid: protectedHeader.kid };
}

beforeAll(async () => {
  const pair = await generateKeyPair("EdDSA", { crv: "Ed25519" });
  const jwk = await exportJWK(pair.publicKey);
  portalKey = {
    privateKey: pair.privateKey,
    jwks: { keys: [{ ...jwk, kid: "portal-1", alg: "EdDSA", use: "sig" }] },
  };
  edgePublicKey = await importSPKI(DEV_PUBLIC_KEY, "EdDSA");
});

beforeEach(() => {
  seen = [];
  mcpReply = null;
  account.lookups = 0;
  account.accountOverride = null;
  account.failedLookups = 0;
  account.sessionAgeMs = 0;
  resetJwksCache();
  resetEdgeServices();
});

describe("portal surface: sessions", () => {
  it("turns a session cookie into an aomi-edge bearer scoped to the agent resource", async () => {
    const response = await portal("/v1/agent/sessions?limit=2", {
      headers: { cookie: "session=user", "x-session-id": "thread-1" },
      origin: PORTAL,
    });
    expect(response.status).toBe(200);
    const [upstream] = seen;
    expect(upstream.url).toBe(`${AGENT}/v1/agent/sessions?limit=2`);
    expect(upstream.headers.cookie).toBeUndefined();
    expect(upstream.headers["x-thread-id"]).toBe("thread-1");
    const { payload, kid } = await upstreamBearer(upstream);
    expect(kid).toBe("aomi-edge-dev-1");
    expect(payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-api-server",
      role: "user",
      scope: "aomi:read",
      resource: `${PORTAL}/v1/agent`,
      auth_source: "session",
      principal_class: "user",
      sid: "session-bound",
    });
    expect(payload.exp! - payload.iat!).toBe(15 * 60);
    // Only the policy's response headers come back, never the upstream cookie.
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("x-request-id")).toBe("rid-1");
    expect(response.headers.get("server-timing")).toMatch(/edge_auth;dur=/);
  });

  it("tells the agent API about analytics consent only for a browser that accepted", async () => {
    const consent = async (headers: Record<string, string>) => {
      const response = await portal("/v1/agent/chat", {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: "{}",
        origin: PORTAL,
      });
      expect(response.status).toBe(200);
      return seen.at(-1)!.headers["x-aomi-analytics-consent"];
    };
    const accepted = "__Host-aomi-analytics-consent=accepted";
    expect(await consent({ cookie: `session=user; ${accepted}` })).toBe("accepted");
    // api-server believes the header only beside these: product-mono replays
    // them in aomi/bin/api-server/tests/fixtures/edge-chat-consent.json.
    const { headers } = seen.at(-1)!;
    expect(headers.origin).toBe(PORTAL);
    expect(decodeJwt(headers.authorization!.slice("Bearer ".length))).toMatchObject({
      iss: "aomi-edge",
      auth_source: "session",
    });
    expect(await consent({ cookie: `session=guest; ${accepted}` })).toBe("accepted");
    expect(await consent({ cookie: "session=user" })).toBeUndefined();
    // Neither a sibling subdomain's cookie nor a client's own header counts.
    expect(await consent({ cookie: "session=user; aomi-analytics-consent=accepted" })).toBeUndefined();
    expect(await consent({ cookie: "session=user", "x-aomi-analytics-consent": "accepted" })).toBeUndefined();
  });

  it("refuses a cookie write without a trusted origin (CSRF)", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "csrf_failed" },
    });
    expect(seen).toHaveLength(0);
  });

  it("ignores a cookie presented from a foreign origin on a read", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: { cookie: "session=user" },
      origin: "https://evil.example",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "unauthenticated" },
    });
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/agent"`,
    );
    expect(account.lookups).toBe(0);
  });

  it("resolves the canonical account again after a merge", async () => {
    for (const id of [null, "usr_merged_target"]) {
      account.accountOverride = id;
      const response = await portal("/v1/agent/sessions?limit=2", {
        headers: { cookie: "session=user" }, origin: PORTAL,
      });
      expect(response.status).toBe(200);
      expect((await upstreamBearer(seen.at(-1)!)).payload.sub).toBe(id ?? SESSIONS.user!.sub);
    }
  });

  it("lets the portal session set and clear a person key with the credentials scope", async () => {
    const path = "/v1/account/packages/15/secrets/PERSON_KEY";
    for (const method of ["PUT", "DELETE"]) {
      const response = await portal(path, {
        method,
        headers: { cookie: "session=user", "content-type": "application/json" },
        origin: PORTAL,
        body: method === "PUT" ? '{"value":"k"}' : undefined,
      });
      expect(response.status).toBe(200);
    }
    expect(seen.map((call) => call.url)).toEqual([
      `${AGENT}${path}`,
      `${AGENT}${path}`,
    ]);
    for (const call of seen) {
      expect((await upstreamBearer(call)).payload).toMatchObject({
        scope: "account:credentials:write",
        resource: `${PORTAL}/v1/account`,
      });
    }
  });

  it("removes a package only with the packages and the credentials scope", async () => {
    const path = "/v1/account/packages/15";
    const remove = async (scope: string) =>
      portal(path, {
        method: "DELETE",
        headers: {
          authorization: `Bearer ${await oauthToken({ sub: "user", scope, aud: `${PORTAL}/v1/account` })}`,
        },
      });
    for (const scope of ["account:packages:write", "account:credentials:write"])
      expect((await remove(scope)).status).toBe(403);
    expect(seen).toHaveLength(0);
    const both = "account:packages:write account:credentials:write";
    expect((await remove(both)).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload.scope).toBe(both);
  });

  it("mints only the scope a write needs (never custody:delegate) and refuses a guest's paid write", async () => {
    await portal("/v1/agent/chat", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      origin: PORTAL,
      body: "{}",
    });
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("aomi:act");
    await portal("/v1/agent/chat", {
      method: "POST",
      headers: {
        cookie: "session=guest",
        "content-type": "application/json",
        "payment-signature": "p",
      },
      origin: PORTAL,
      body: "{}",
    });
    // A guest holds no payments capability, so a paid write is refused.
    expect(seen).toHaveLength(1);
  });

  it("answers an unknown Better Auth bearer with 401 and a known one as a session bearer", async () => {
    const bad = await portal("/v1/agent/sessions", {
      headers: { authorization: "Bearer nobody" },
    });
    expect(bad.status).toBe(401);
    expect(await bad.json()).toMatchObject({
      error: { code: "invalid_token" },
    });
    const good = await portal("/v1/account/packages", {
      headers: { authorization: "Bearer user" },
    });
    expect(good.status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      scope: "account:packages:read",
      resource: `${PORTAL}/v1/account`,
    });
  });
});

describe("portal surface: widget sessions", () => {
  it("accepts a widget session from its bound origin and echoes that origin", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "POST",
      headers: {
        authorization: "Bearer aomi_wst_user",
        "content-type": "application/json",
      },
      origin: PARTNER,
      body: '{"message":"hi"}',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(response.headers.get("vary")).toContain("Origin");
    const { payload } = await upstreamBearer(seen[0]);
    // A widget-started chat is the widget's, never the portal's (its ask mode may be Instant).
    expect(payload).toMatchObject({ sub: "acct-widget", auth_source: "widget", scope: "aomi:act" });
    expect(seen[0].headers.origin).toBe(PARTNER);
    expect(seen[0].body).toBe('{"message":"hi"}');
  });

  it("refuses a widget session past its own expiry", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: { authorization: "Bearer aomi_wst_stale" },
      origin: PARTNER,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_widget_session" },
    });
    expect(seen).toHaveLength(0);
  });

  it("refuses a widget session from another origin and never falls back to a cookie", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: {
        authorization: "Bearer aomi_wst_user",
        cookie: "session=user",
      },
      origin: "https://other.example",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_widget_session" },
    });
  });

  it("denies embedded sessions the capabilities a backend bearer would need", async () => {
    const response = await portal("/api/account", {
      headers: { authorization: "Bearer aomi_wst_guest" },
      origin: PARTNER,
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "insufficient_scope" });
  });
});

describe("portal surface: a hosted agent still loading", () => {
  const loading = () =>
    Response.json(
      {
        error: {
          code: "agent_loading",
          message: "Agent 7 is loading on this server. Retry shortly.",
        },
      },
      { status: 503, headers: { "retry-after": "2" } },
    );

  // The agent API answers from `answers` in order, then echoes; every wait is recorded.
  function chat(answers: (() => Response)[]) {
    const waits: number[] = [];
    const fetchImpl: FetchLike = async (request, init) => {
      const response = await world(request, init);
      const next =
        new URL(request.url).origin === AGENT ? answers.shift() : undefined;
      return next ? next() : response;
    };
    const request = new Request(`${PORTAL}/v1/agent/chat`, {
      method: "POST",
      headers: {
        authorization: "Bearer aomi_wst_user",
        "content-type": "application/json",
        origin: PARTNER,
      },
      body: '{"message":"hi"}',
    });
    const response = handleRequest(
      request,
      env,
      fetchImpl,
      async (ms) => void waits.push(ms),
    );
    return { response, waits };
  }

  it("waits out agent_loading at the edge and sends the same turn once the agent is ready", async () => {
    const { response, waits } = chat([loading, loading]);
    expect((await response).status).toBe(200);
    expect(seen.map((record) => record.body)).toEqual(
      Array(3).fill('{"message":"hi"}'),
    );
    expect(waits).toEqual([2_000, 2_000]);
  });

  it("gives up after a bounded number of attempts and keeps the caller's Retry-After", async () => {
    const { response, waits } = chat(Array(20).fill(loading));
    const last = await response;
    expect(last.status).toBe(503);
    expect(last.headers.get("retry-after")).toBe("2");
    expect(await last.json()).toMatchObject({
      error: { code: "agent_loading" },
    });
    expect(seen).toHaveLength(8);
    expect(waits).toHaveLength(7);
  });

  it("never replays any other refusal or failure", async () => {
    for (const answer of [
      () => Response.json({ error: { code: "not_ready" } }, { status: 503 }),
      () => new Response("bad gateway", { status: 502 }),
    ]) {
      seen = [];
      const { response, waits } = chat([answer]);
      expect((await response).status).toBe(answer().status);
      expect(seen).toHaveLength(1);
      expect(waits).toEqual([]);
    }
  });
});

describe("portal surface: OAuth tokens", () => {
  describe.each(["/api/thread/model", "/api/thread/sim/world"])(
    "Fuzzer setup %s",
    (path) => {
      it.each([false, true])(
        "forwards Agent write for guest=%s with the canonical account",
        async (guest) => {
          const token = await oauthToken({
            sub: guest ? "guest" : "user",
            guest,
            scope: "aomi:act",
            aud: `${PORTAL}/v1/agent`,
          });
          const body = JSON.stringify({
            forks: [{ chain_id: 5042002, overrides: [] }],
          });
          const response = await portal(`${path}?user_state=%7B%7D`, {
            method: "POST",
            origin: PARTNER,
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/json",
              "x-session-id": "seed-thread",
            },
            body,
          });
          expect(response.status).toBe(200);
          expect(seen).toHaveLength(1);
          expect(seen[0]).toMatchObject({
            url: `${BACKEND}${path}?user_state=%7B%7D`,
            method: "POST",
            body,
            headers: {
              "x-thread-id": "seed-thread",
              "x-session-id": "seed-thread",
            },
          });
          expect((await upstreamBearer(seen[0])).payload).toMatchObject({
            sub: guest ? "acct-guest" : "acct-user",
            aud: "aomi-backend",
          });
        },
      );

      it("requires Agent write and rejects another resource without forwarding", async () => {
        for (const grant of [
          { scope: "aomi:read", aud: `${PORTAL}/v1/agent`, status: 403 },
          { scope: "aomi:act", aud: `${PORTAL}/v1/pipeline`, status: 401 },
        ]) {
          const token = await oauthToken({ sub: "user", ...grant });
          const response = await portal(path, {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: "{}",
          });
          expect(response.status).toBe(grant.status);
        }
        expect(seen).toHaveLength(0);
      });

      it("binds DPoP to the public URL despite spoofed forwarding headers", async () => {
        const key = await generateKeyPair("ES256");
        const jwk = await exportJWK(key.publicKey);
        const token = await oauthToken({
          sub: "user",
          scope: "aomi:act",
          aud: `${PORTAL}/v1/agent`,
          cnf: { jkt: await calculateJwkThumbprint(jwk) },
        });
        const proof = (origin: string) =>
          new SignJWT({
            htm: "POST",
            htu: `${origin}${path}`,
            jti: crypto.randomUUID(),
            ath: Buffer.from(new Uint8Array(tokenHash)).toString("base64url"),
          })
            .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
            .setIssuedAt()
            .sign(key.privateKey);
        const tokenHash = await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(token),
        );
        for (const [origin, status] of [
          [UPSTREAM, 401],
          [PORTAL, 200],
        ] as const) {
          const response = await portal(path, {
            method: "POST",
            headers: {
              authorization: `DPoP ${token}`,
              dpop: await proof(origin),
              host: "attacker.example",
              "x-forwarded-host": "attacker.example",
              "x-forwarded-proto": "http",
            },
            body: "{}",
          });
          expect(response.status).toBe(status);
        }
        expect(seen).toHaveLength(1);
        expect(seen[0].headers.dpop).toBeUndefined();
      });

      it("preserves anonymous, cookie and widget access rules", async () => {
        const anonymous = await portal(path, { method: "POST", body: "{}" });
        expect(anonymous.status).toBe(path === "/api/thread/model" ? 200 : 401);
        const cookie = await portal(path, {
          method: "POST",
          origin: PARTNER,
          headers: { cookie: "session=user" },
          body: "{}",
        });
        expect(cookie.status).toBe(403);
        const widget = await portal(path, {
          method: "POST",
          origin: PARTNER,
          headers: { authorization: "Bearer aomi_wst_user" },
          body: "{}",
        });
        expect(widget.status).toBe(200);
      });
    },
  );

  it("does not extend Agent grants to unrelated backend controls", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:act",
      aud: `${PORTAL}/v1/agent`,
    });
    const response = await portal("/api/exec/simulate", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: "{}",
    });
    expect(response.status).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it("verifies an access token against the portal JWKS and forwards an oauth-sourced bearer", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read aomi:act",
      aud: `${PORTAL}/v1/agent`,
    });
    const response = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    const { payload } = await upstreamBearer(seen[0]);
    expect(payload).toMatchObject({
      sub: "acct-user",
      scope: "aomi:read",
      auth_source: "oauth",
      client_id: "client-1",
      grant_id: "grant-1",
    });
    expect(payload.sid).toBeUndefined();
  });

  it("refuses a token for another resource and a scope the token lacks", async () => {
    const pipeline = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/pipeline`,
    });
    const wrongResource = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${pipeline}` },
    });
    expect(wrongResource.status).toBe(401);
    const rungless = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
    });
    const write = await portal("/v1/agent/chat", {
      method: "POST",
      headers: {
        authorization: `Bearer ${rungless}`,
        "content-type": "application/json",
      },
      body: "{}",
    });
    expect(write.status).toBe(403);
    expect(write.headers.get("www-authenticate")).toContain(
      'error="insufficient_scope"',
    );
    expect(write.headers.get("www-authenticate")).toContain(
      'scope="aomi:act"',
    );
  });

  it("holds guests to the resource's guest ceiling", async () => {
    const token = await oauthToken({
      sub: "guest",
      guest: true,
      scope: "aomi:read payments:submit",
      aud: `${PORTAL}/v1/agent`,
    });
    const response = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(403);
  });

  it("lets a registered partner widget call cross-origin, and nobody else", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
    });
    const partner = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${token}` },
      origin: PARTNER,
    });
    expect(partner.status).toBe(200);
    const stranger = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${token}` },
      origin: "https://stranger.example",
    });
    expect(stranger.status).toBe(401);
  });

  it("requires and verifies a DPoP proof for a DPoP-bound token", async () => {
    const dpopKey = await generateKeyPair("ES256");
    const publicJwk = await exportJWK(dpopKey.publicKey);
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
      cnf: { jkt: await calculateJwkThumbprint(publicJwk) },
    });
    const proof = async (htu: string, accessToken = token) =>
      new SignJWT({
        htm: "GET",
        htu,
        jti: crypto.randomUUID(),
        ath: Buffer.from(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(accessToken),
          ),
        ).toString("base64url"),
      })
        .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk: publicJwk })
        .setIssuedAt()
        .sign(dpopKey.privateKey);

    const missing = await portal("/v1/agent/sessions", {
      headers: { authorization: `DPoP ${token}` },
    });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toMatch(
      /^DPoP error="invalid_dpop_proof"/,
    );

    const wrongUrl = await portal("/v1/agent/sessions", {
      headers: {
        authorization: `DPoP ${token}`,
        dpop: await proof(`${PORTAL}/v1/agent/other`),
      },
    });
    expect(wrongUrl.status).toBe(401);

    const ok = await portal("/v1/agent/sessions?x=1", {
      headers: {
        authorization: `DPoP ${token}`,
        dpop: await proof(`${PORTAL}/v1/agent/sessions`),
      },
    });
    expect(ok.status).toBe(200);
    expect(seen.at(-1)!.headers.dpop).toBeUndefined();
  });
});

describe("portal surface: MCP", () => {
  it("advertises only the tool's own OAuth scope", async () => {
    mcpReply = ({ id }) => ({
      jsonrpc: "2.0", id,
      result: {
        nextCursor: "next",
        tools: ["run_code", "aomi_read", "aomi_retrieve", "aomi_wallet", "aomi_workflow", "aomi_chat", "aomi_commit", "unknown"]
          .map(name => ({ name, _meta: { label: name } })),
      },
    });
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await oauthToken({ sub: "user", scope: "aomi:read", aud: `${PORTAL}/v1/mcp` })}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    const noauth = { type: "noauth" };
    const oauth = (scope: string) => ({ type: "oauth2", scopes: [scope] });
    const descriptor = (name: string, ...securitySchemes: unknown[]) =>
      ({ name, securitySchemes, _meta: { label: name, securitySchemes } });
    expect(await response.json()).toEqual({
      jsonrpc: "2.0", id: 1,
      result: {
        nextCursor: "next",
        tools: [
          descriptor("run_code", noauth),
          descriptor("aomi_read", noauth, oauth("aomi:read")),
          descriptor("aomi_retrieve", noauth, oauth("aomi:act")),
          descriptor("aomi_wallet", oauth("aomi:act")),
          descriptor("aomi_workflow", oauth("aomi:act")),
          descriptor("aomi_chat", oauth("aomi:act")),
          descriptor("aomi_commit", oauth("aomi:execute")),
          { name: "unknown", _meta: { label: "unknown" } },
        ],
      },
    });
  });

  it.each([
    ["server/discover", undefined],
    ["tools/list", undefined],
    ["tools/call", "aomi_chat"],
  ])("preserves the modern %s routing headers through the edge", async (method, name) => {
    const token = await oauthToken({
      sub: "user", scope: "aomi:read aomi:act",
      aud: `${PORTAL}/v1/mcp`,
      client_id: "https://oauth-client.example/metadata/client.json",
    });
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`, "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28", "mcp-method": method,
        ...(name ? { "mcp-name": name } : {}),
        "user-agent": "claude-code/2.1.0 (cli)",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: {
        ...(name ? { name, arguments: {} } : {}),
        _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} },
      } }),
    });
    expect(response.status).toBe(200);
    expect(seen[0].headers["mcp-method"]).toBe(method);
    expect(seen[0].headers["mcp-name"]).toBe(name);
    expect(seen[0].headers["mcp-protocol-version"]).toBe("2026-07-28");
    // The client's User-Agent is api-server's attribution fallback.
    expect(seen[0].headers["user-agent"]).toBe("claude-code/2.1.0 (cli)");
    expect((await upstreamBearer(seen[0])).payload.client_id).toBe("https://oauth-client.example/metadata/client.json");
  });

  it("exposes the upstream MCP protocol version to an authorized browser client", async () => {
    const token = await oauthToken({
      sub: "user", scope: "aomi:read aomi:act", aud: `${PORTAL}/v1/mcp`,
    });
    const response = await portal("/v1/mcp", {
      method: "POST", origin: PARTNER,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28",
        "mcp-method": "tools/list",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("mcp-protocol-version")).toBe("2026-07-28");
    expect(
      response.headers
        .get("access-control-expose-headers")!
        .toLowerCase()
        .split(/,\s*/),
    ).toContain("mcp-protocol-version");
  });

  it("admits browser MCP routing headers in preflight", async () => {
    const response = await portal("/v1/mcp", {
      method: "OPTIONS", origin: "https://client.example",
      headers: { "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type,mcp-protocol-version,mcp-method,mcp-name" },
    });
    expect(response.status).toBe(204);
    const allowed = response.headers
      .get("access-control-allow-headers")!
      .toLowerCase()
      .split(/,\s*/);
    for (const header of ["mcp-protocol-version", "mcp-method", "mcp-name"])
      expect(allowed).toContain(header);
  });

  it("challenges an anonymous MCP call with the resource metadata and re-authorization scopes", async () => {
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"aomi_wallet","arguments":{"action":"policy"}},"id":1}',
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="invalid_token", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/mcp", scope="aomi:read aomi:act aomi:execute offline_access"`,
    );
    expect(await response.json()).toMatchObject({
      jsonrpc: "2.0",
      error: { code: -32000 },
      id: null,
    });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("refuses a session cookie on MCP and forwards an OAuth grant with every scope it holds", async () => {
    const cookie = await portal("/v1/mcp", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      origin: PORTAL,
      body: "{}",
    });
    expect(cookie.status).toBe(401);
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read aomi:act",
      aud: `${PORTAL}/v1/mcp`,
    });
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28",
      },
      body: '{"jsonrpc":"2.0","method":"tools/list","id":2}',
    });
    expect(response.status).toBe(200);
    const [upstream] = seen;
    expect(upstream.url).toBe(`${AGENT}/v1/mcp`);
    expect(upstream.headers["mcp-protocol-version"]).toBe("2026-07-28");
    expect(upstream.body).toBe(
      '{"jsonrpc":"2.0","method":"tools/list","id":2}',
    );
    expect((await upstreamBearer(upstream)).payload).toMatchObject({
      scope: "aomi:read aomi:act",
      resource: `${PORTAL}/v1/mcp`,
    });
  });
});

describe("portal surface: per-tool scopes on the one Aomi MCP", () => {
  const call = (token: string | null, name: string, args: Record<string, unknown> = {}) =>
    portal("/v1/mcp", {
      method: "POST",
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } }),
    });
  const token = (scope: string) => oauthToken({ sub: "user", scope, aud: `${PORTAL}/v1/mcp`, budget: { microusd: 20_000_000, period: "day" } });

  it("sends PostHog nothing for an MCP client, whatever cookie and origin it claims", async () => {
    const cookie = "session=user; __Host-aomi-analytics-consent=accepted";
    env.POSTHOG_PROJECT_TOKEN = "test";
    try {
      for (const claims of [{}, { cookie }, { cookie, origin: PORTAL }])
        for (const path of ["/v1/mcp", "/v1/agent/chat"]) {
          const response = await portal(path, {
            method: "POST",
            headers: {
              ...claims,
              authorization: `Bearer ${await oauthToken({ sub: "user", scope: "aomi:act", aud: `${PORTAL}${path === "/v1/mcp" ? path : "/v1/agent"}` })}`,
              "content-type": "application/json",
              "x-aomi-analytics-consent": "accepted",
            },
            body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "aomi_read", arguments: { kind: "wallets" } } }),
          });
          expect(response.status).toBe(200);
        }
    } finally {
      delete env.POSTHOG_PROJECT_TOKEN;
    }
    expect(seen).toHaveLength(6);
    for (const { url, headers } of seen) {
      expect(url.startsWith(POSTHOG_HOST)).toBe(false);
      expect(headers["x-aomi-analytics-consent"]).toBeUndefined();
    }
  });

  it.each([
    ["a batch", '[{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"aomi_commit"}}]'],
    ["a string", '"tools/call"'],
    ["a number", "7"],
    ["invalid JSON", "{not json"],
  ])("answers %s with 400 and forwards nothing", async (_, body) => {
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${await token("aomi:read")}`, "content-type": "application/json" },
      body,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32600 }, id: null });
    expect(seen).toHaveLength(0);
  });

  const budgeted = () =>
    oauthToken({ sub: "user", scope: "aomi:execute", aud: `${PORTAL}/v1/mcp`, budget: { microusd: 20_000_000, period: "day" } });

  it.each(["aomi_retrieve", "aomi_commit"])("forwards the grant's budget root on %s", async (name) => {
    expect((await call(await budgeted(), name)).status).toBe(200);
    expect(seen[0].headers["x-aomi-grant-budget-microusd"]).toBe("20000000");
    expect(seen[0].headers["x-aomi-grant-budget-period"]).toBe("day");
    expect((await upstreamBearer(seen[0])).payload.grant_id).toBeUndefined();
  });

  it("allows proof-only MCP checkout without granting credit from client headers", async () => {
    await call(await budgeted(), "aomi_read");
    await call(await budgeted(), "aomi_chat");
    const response = await portal("/v1/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${await oauthToken({ sub: "user", scope: "aomi:act", aud: `${PORTAL}/v1/mcp` })}`,
        "content-type": "application/json",
        "x-aomi-grant-budget-microusd": "100000000",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "aomi_retrieve" } }),
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(3);
    for (const upstream of seen.slice(0,2)) expect(upstream.headers["x-aomi-grant-budget-microusd"]).toBeUndefined();
    expect(seen[2].headers).toMatchObject({
      "x-aomi-proof-only":"1", "x-aomi-grant-budget-microusd":"0",
    });
  });

  it.each([
    ["offline_access", "aomi_read", "aomi:read offline_access"],
    ["offline_access", "aomi_wallet", "aomi:act offline_access"],
    ["aomi:read offline_access", "aomi_chat", "aomi:act offline_access"],
    ["aomi:read", "aomi_wallet", "aomi:act"],
    ["aomi:read", "aomi_workflow", "aomi:act"],
    ["aomi:read", "aomi_retrieve", "aomi:act"],
    ["aomi:act", "aomi_commit", "aomi:execute"],
  ])("steps a %s grant up before %s reaches api-server", async (scope, name, challenge) => {
    const response = await call(await token(scope), name);
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="insufficient_scope", scope="${challenge}", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/mcp"`,
    );
    expect(await response.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32000, message: "insufficient_scope" } });
    expect(seen).toHaveLength(0);
  });

  it.each([
    ["offline_access", "aomi_search", "offline_access"],
    ["offline_access", "run_code", "offline_access"],
    ["aomi:read", "aomi_read", "aomi:read"],
    ["aomi:act", "aomi_wallet", "aomi:act aomi:read"],
    ["aomi:act", "aomi_read", "aomi:act aomi:read"],
    ["aomi:act", "aomi_chat", "aomi:act aomi:read"],
    ["aomi:act", "aomi_workflow", "aomi:act aomi:read"],
    ["aomi:act", "aomi_retrieve", "aomi:act aomi:read"],
    ["aomi:execute", "aomi_wallet", "aomi:execute aomi:read aomi:act"],
    ["aomi:execute", "aomi_commit", "aomi:execute aomi:read aomi:act"],
    ["offline_access", "aomi_not_a_tool", "offline_access"],
    ["offline_access", "constructor", "offline_access"],
  ])("forwards a %s grant's %s call with the ladder's lower rungs", async (scope, name, forwarded) => {
    const response = await call(await token(scope), name);
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect((await upstreamBearer(seen[0])).payload.scope).toBe(forwarded);
  });

  it("serves the public and cap tools without a token, untouched, and challenges every other tool", async () => {
    const tokenless = ["aomi_search", "run_code", "aomi_read", "aomi_retrieve"];
    for (const name of tokenless) {
      expect((await call(null, name, { build: "bld_0", cap: "cap_x" })).status).toBe(200);
    }
    expect(seen.every((record) => !record.headers.authorization)).toBe(true);
    expect(JSON.parse(seen[3]!.body)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "aomi_retrieve", arguments: { build: "bld_0", cap: "cap_x" } },
    });
    for (const name of ["aomi_wallet", "aomi_workflow", "aomi_chat", "aomi_commit", "constructor"]) {
      const response = await call(null, name);
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
    }
    expect(seen).toHaveLength(tokenless.length);
  });
});

describe("portal surface: run_code admission on MCP", () => {
  /** A Workers rate limiter that admits `allow` calls per key and records every key. */
  const limiter = (allow: number) => {
    const keys: string[] = [];
    return {
      keys,
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: keys.filter((seen) => seen === key).length <= allow };
      },
    };
  };
  const call = (name: string, init: { token?: string; ip?: string; env: Partial<EdgeEnv> }) =>
    portal("/v1/mcp", {
      method: "POST",
      env: init.env,
      headers: {
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...(init.ip ? { "cf-connecting-ip": init.ip } : {}),
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: { prompt: "secret" } } }),
    });
  /** The refusal reaches the model: a 200 JSON-RPC tool error, with Retry-After. */
  const refusedWith = async (response: Response) => {
    expect(response.status).toBe(200);
    expect(response.headers.get("retry-after")).toBe("60");
    const body = await response.json();
    expect(body).toMatchObject({ jsonrpc: "2.0", id: 9, result: { isError: true } });
    expect(JSON.parse(body.result.content[0].text)).toEqual(body.result.structuredContent);
    expect(body.result.structuredContent).toMatchObject({ code: "rate_limited", retryable: true });
    return body.result.structuredContent;
  };

  it("counts a tokenless run_code by client IP and refuses with api-server's rate_limited tool error", async () => {
    const anonymous = limiter(1);
    const limits = { RUN_LIMIT_ANONYMOUS: anonymous, RUN_LIMIT_SIGNED_IN: limiter(1) };
    expect((await call("run_code", { ip: "203.0.113.7", env: limits })).status).toBe(200);
    const error = await refusedWith(await call("run_code", { ip: "203.0.113.7", env: limits }));
    expect(error.next).toEqual([
      { tool: "run_code", why: "Retry the same call after Retry-After." },
      {
        method: `GET ${PORTAL}/.well-known/oauth-protected-resource/v1/mcp`,
        why: "Sign in with OAuth; signed-in callers may start 20 runs a minute.",
      },
    ]);
    // Another address has its own budget; other tools are never counted.
    await call("run_code", { ip: "203.0.113.8", env: limits });
    await call("aomi_search", { ip: "203.0.113.7", env: limits });
    expect(anonymous.keys).toEqual(["default:ip:203.0.113.7", "default:ip:203.0.113.7", "default:ip:203.0.113.8"]);
    expect(seen).toHaveLength(3);
  });

  it("counts a signed-in run_code by the verified account, not the IP", async () => {
    const signedIn = limiter(1);
    const limits = { RUN_LIMIT_ANONYMOUS: limiter(1), RUN_LIMIT_SIGNED_IN: signedIn };
    const token = await oauthToken({ sub: "user", scope: "aomi:read", aud: `${PORTAL}/v1/mcp` });
    expect((await call("run_code", { token, ip: "203.0.113.7", env: limits })).status).toBe(200);
    expect((await refusedWith(await call("run_code", { token, ip: "203.0.113.9", env: limits }))).next).toHaveLength(1);
    expect(signedIn.keys).toEqual(["default:account:acct-user", "default:account:acct-user"]);
    // A tokenless run from the same address still has its own budget.
    expect((await call("run_code", { ip: "203.0.113.7", env: limits })).status).toBe(200);
    expect(seen).toHaveLength(2);
  });

  it("counts a guest's run_code by IP on the anonymous limit", async () => {
    const anonymous = limiter(1);
    const limits = { RUN_LIMIT_ANONYMOUS: anonymous, RUN_LIMIT_SIGNED_IN: limiter(1) };
    const token = await oauthToken({ sub: "guest", guest: true, scope: "aomi:read", aud: `${PORTAL}/v1/mcp` });
    expect((await call("run_code", { ip: "203.0.113.7", env: limits })).status).toBe(200);
    await refusedWith(await call("run_code", { token, ip: "203.0.113.7", env: limits }));
    expect(anonymous.keys).toEqual(["default:ip:203.0.113.7", "default:ip:203.0.113.7"]);
  });

  it("admits every run when no limiter is bound", async () => {
    for (let i = 0; i < 12; i += 1) expect((await call("run_code", { ip: "203.0.113.7", env: {} })).status).toBe(200);
    expect(seen).toHaveLength(12);
  });
});

describe("portal surface: backend /api allowlist, payment and public routes", () => {
  it("sends the manager's control-plane routes to MANAGER_ORIGIN, still as the signed-in account", async () => {
    const withManager = { ...env, MANAGER_ORIGIN: MANAGER };
    const call = (path: string) =>
      handleRequest(
        new Request(`${PORTAL}${path}`, {
          headers: { cookie: "session=user", origin: PORTAL },
        }),
        withManager,
        world,
      );
    expect((await call("/api/account/channels")).status).toBe(200);
    expect(
      (await call("/api/integrations/github-app/oauth/start")).status,
    ).toBe(200);
    expect((await call("/api/account")).status).toBe(200);
    expect(seen.map((record) => record.url)).toEqual([
      `${MANAGER}/api/account/channels`,
      `${MANAGER}/api/integrations/github-app/oauth/start`,
      `${BACKEND}/api/account`,
    ]);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-backend",
    });
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it("forwards allowlisted /api routes to the backend pool with an account bearer", async () => {
    const response = await portal("/api/thread/catalog", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(response.status).toBe(200);
    const [upstream] = seen;
    expect(upstream.url).toBe(`${BACKEND}/api/thread/catalog`);
    expect((await upstreamBearer(upstream)).payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-backend",
      role: "user",
    });
  });

  it("sends the manager-owned control-plane routes to MANAGER_ORIGIN once it is set", async () => {
    const unset = await portal("/api/account/channels", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(unset.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/account/channels`);
    seen = [];
    const channels = await portal("/api/account/channels", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
      env: { MANAGER_ORIGIN: MANAGER },
    });
    expect(channels.status).toBe(200);
    expect(seen[0].url).toBe(`${MANAGER}/api/account/channels`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-backend",
    });
    // The rest of /api/account and the chat routes stay on the backend pool.
    const settings = await portal("/api/account", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
      env: { MANAGER_ORIGIN: MANAGER },
    });
    expect(settings.status).toBe(200);
    expect(seen[1].url).toBe(`${BACKEND}/api/account`);
  });

  it("mints the browser's raw backend bearer as aomi-edge for the portal's own sessions only", async () => {
    const response = await portal("/v1/account/bearer", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as {
      bearer: string;
      expires_at: number;
    };
    const { payload, protectedHeader } = await jwtVerify(
      body.bearer,
      edgePublicKey,
      { issuer: "aomi-edge" },
    );
    expect(payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-backend",
      role: "user",
    });
    expect(protectedHeader.kid).toBe("aomi-edge-dev-1");
    expect(body.expires_at).toBe(payload.exp);
    expect(seen).toHaveLength(0);

    // Any https site may embed the widget, so an embedded session never gets a raw token.
    const widget = await portal("/v1/account/bearer", {
      headers: { authorization: "Bearer aomi_wst_user" },
      origin: PARTNER,
    });
    expect(widget.status).toBe(403);
    expect(await widget.json()).toEqual({ error: "insufficient_scope" });
    const oauth = await portal("/v1/account/bearer", {
      headers: {
        authorization: `Bearer ${await oauthToken({ sub: "user", scope: "aomi:read", aud: AGENT })}`,
      },
    });
    expect(oauth.status).toBe(401);
    expect(
      await portal("/v1/account/bearer", { method: "POST", origin: PORTAL }),
    ).toMatchObject({ status: 404 });
  });

  it("serves public models and requires an account for the thread catalog", async () => {
    const models = await portal("/api/thread/models");
    expect(models.status).toBe(200);
    expect(await models.json()).toEqual(["gpt", 3, "claude"]);
    const publicCalls = seen.length;
    const catalog = await portal("/api/thread/catalog", { origin: PARTNER });
    expect(catalog.status).toBe(401);
    expect(seen).toHaveLength(publicCalls);
    expect(seen.every((call) => call.headers.authorization === undefined)).toBe(
      true,
    );
    const settings = await portal("/api/account", {
      headers: { cookie: "session=guest" },
      origin: PORTAL,
    });
    expect(settings.status).toBe(403);
    expect(await settings.json()).toEqual({ error: "insufficient_scope" });
    const anonymousSettings = await portal("/v1/account/keys");
    expect(anonymousSettings.status).toBe(401);
  });

  it("resolves an agent key on Backend without a session or Manager routing", async () => {
    const response = await portal("/api/agents/resolve", {
      headers: { "Aomi-Agent-Key": "agent-key-fixture" },
      env: { MANAGER_ORIGIN: MANAGER },
    });
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/agents/resolve`);
    expect(seen[0].headers["aomi-agent-key"]).toBe("agent-key-fixture");
    expect(seen[0].headers.authorization).toBeUndefined();
  });

  it("passes the composer's token search to Backend, not the Manager", async () => {
    const response = await portal("/api/tokens/search?q=usdc&chain=eip155%3A8453", {
      env: { MANAGER_ORIGIN: MANAGER },
    });
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/tokens/search?q=usdc&chain=eip155%3A8453`);
  });

  it("serves the keys vault under /v1/account from its backend route", async () => {
    const keys = await portal("/v1/account/keys?client_id=c1", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(keys.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/secrets?client_id=c1`);
    const oauth = await portal("/v1/account/keys/BYOK%3Aopenai", {
      method: "DELETE",
      headers: {
        authorization: `Bearer ${await oauthToken({ sub: "user", scope: "account:credentials:write", aud: `${PORTAL}/v1/account` })}`,
      },
    });
    expect(oauth.status).toBe(200);
    expect(seen[1].url).toBe(`${BACKEND}/api/secrets/BYOK%3Aopenai`);
    const guest = await portal("/v1/account/keys", {
      headers: { cookie: "session=guest" },
      origin: PORTAL,
    });
    expect(guest.status).toBe(403);
    // The /api names are gone; the pages answer them.
    for (const path of ["/api/secrets", "/api/account/transaction-safety"]) {
      const old = await portal(path, {
        headers: { cookie: "session=user" },
        origin: PORTAL,
      });
      expect(((await old.json()) as { tag?: string }).tag).toBe("vercel");
    }
  });

  it("serves pages through the private Worker with no HTTP upstream", async () => {
    let forwarded: Request | undefined;
    const response = await portal("/settings?tab=wallet", {
      headers: { cookie: "session=private", "cf-connecting-ip": "192.0.2.1" },
      env: {
        PORTAL_UPSTREAM_ORIGIN: undefined,
        PORTAL_PAGES: {
          fetch: async (request) => {
            forwarded = request;
            return new Response("page", {
              headers: { "set-cookie": "page=1; Secure" },
            });
          },
        },
      },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("page");
    expect(forwarded?.url).toBe(`${PORTAL}/settings?tab=wallet`);
    expect(forwarded?.headers.get("cookie")).toBe("session=private");
    expect(forwarded?.headers.get("x-forwarded-host")).toBe(
      new URL(PORTAL).host,
    );
    expect(response.headers.get("set-cookie")).toBe("page=1; Secure");
    expect(seen).toHaveLength(0);
  });

  it("lets no other site frame a page", async () => {
    const env = {
      BUILD_HOSTS: "build-staging.aomi.dev",
      PORTAL_PAGES: { fetch: async () => new Response("page") },
    };
    for (const path of ["/", "/agent/alice/helper", "/settings"]) {
      const page = await portal(path, { env });
      expect(page.headers.get("content-security-policy")).toBeNull();
      expect(page.headers.get("x-frame-options")).toBe("DENY");
    }
  });

  it("streams a page request body to the binding and preserves redirects", async () => {
    const response = await portal("/page-action?next=home", {
      method: "POST",
      body: "payload",
      env: {
        PORTAL_UPSTREAM_ORIGIN: undefined,
        PORTAL_PAGES: {
          fetch: async (request) => {
            expect(request.method).toBe("POST");
            expect(await request.text()).toBe("payload");
            return new Response(null, {
              status: 303,
              headers: { location: "/home" },
            });
          },
        },
      },
    });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/home");
    expect(seen).toHaveLength(0);
  });

  it("keeps API routes at Edge when a page Worker is bound", async () => {
    let pageCalls = 0;
    const response = await portal("/api/thread/models", {
      env: {
        PORTAL_PAGES: {
          fetch: async () => {
            pageCalls++;
            return new Response("page");
          },
        },
      },
    });
    expect(pageCalls).toBe(0);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(["gpt", 3, "claude"]);
  });

  it("does not fall back to HTTP when the bound page Worker fails", async () => {
    const response = await portal("/settings", {
      env: {
        PORTAL_PAGES: {
          fetch: async () => {
            throw new Error("page unavailable");
          },
        },
      },
    });
    expect(response.status).toBe(502);
    expect(seen).toHaveLength(0);
  });

  it("answers 404 for an /api method the allowlist does not name and passes unknown paths to Vercel", async () => {
    const wrongMethod = await portal("/api/thread/models", { method: "POST" });
    expect(wrongMethod.status).toBe(404);
    const vercel = await portal("/api/not-moved", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      body: "{}",
    });
    expect(vercel.status).toBe(200);
    const body = (await vercel.json()) as Seen & { tag: string };
    expect(body.tag).toBe("vercel");
    expect(body.url).toBe(`${UPSTREAM}/api/not-moved`);
    expect(body.headers.cookie).toBe("session=user");
    expect(body.headers["x-forwarded-host"]).toBe("portal.example");
    // The portal's own Set-Cookie reaches the browser untouched.
    expect(vercel.headers.get("set-cookie")).toBe("nope=1");
  });

  it("mints payment-audience bearers for credits and funding events", async () => {
    const read = await portal("/v1/account/credits", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(read.status).toBe(200);
    expect(seen[0].url).toBe(`${PAYMENT}/v1/account/credits`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      aud: "aomi-payment",
      scope: "account:credits:read",
    });
    const fund = await portal("/v1/account/credits/funding-events", {
      method: "POST",
      headers: {
        cookie: "session=user",
        "content-type": "application/json",
        "payment-signature": "sig",
      },
      origin: PORTAL,
      body: "{}",
    });
    expect(fund.status).toBe(200);
    expect((await upstreamBearer(seen[1])).payload.scope).toBe(
      "account:credits:fund payments:submit",
    );
    expect(seen[1].headers["payment-signature"]).toBe("sig");
  });

  it("projects the public package catalog to public fields only", async () => {
    const response = await portal("/api/public/catalog/packages", {
      headers: { cookie: "session=user" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      packages: [
        {
          id: "aomi/defillama",
          display_name: "DefiLlama",
          description: "Prices",
          icon_url: "/api/packages/aomi%2Fdefillama/icon",
          chains: ["ethereum", "base"],
          tags: ["data"],
          tool_count: 5,
          verified: true,
          skills: [{ id: "yields", description: "Pool yields" }],
        },
      ],
    });
  });

  it("serves a package icon from the backend credential-free", async () => {
    const icon = await portal("/api/packages/acme%2Ffeed/icon", {
      headers: { cookie: "session=user", authorization: "Bearer caller" },
    });
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toBe("image/png");
    expect(icon.headers.get("set-cookie")).toBeNull();
    expect(new Uint8Array(await icon.arrayBuffer())).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );
    expect(seen[0].url).toBe(`${BACKEND}/api/packages/acme%2Ffeed/icon`);
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers.authorization).toBeUndefined();
    const write = await portal("/api/packages/acme%2Ffeed/icon", {
      method: "POST",
    });
    expect(write.status).toBe(405);
  });

  it("serves a token icon from the backend credential-free", async () => {
    const icon = await portal("/api/tokens/usdc/icon", {
      headers: { cookie: "session=user", authorization: "Bearer caller" },
    });
    expect(icon.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/tokens/usdc/icon`);
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers.authorization).toBeUndefined();
    expect((await portal("/api/tokens/usdc/icon", { method: "POST" })).status).toBe(405);
  });

  it("keeps a public icon in the data center's cache and serves it from there", async () => {
    const kept = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: async (key: string) => kept.get(key)?.clone(),
        put: async (key: string, icon: Response) => void kept.set(key, icon),
      },
    });
    try {
      const first = await portal("/api/tokens/usdc/icon");
      const again = await portal("/api/tokens/usdc/icon?v=2", { headers: { origin: "https://partner.example" } });
      expect(seen).toHaveLength(1);
      expect(await again.arrayBuffer()).toEqual(await first.arrayBuffer());
      expect(again.headers.get("access-control-allow-origin")).toBe("*");
      expect(again.headers.get("set-cookie")).toBeNull();
      // Only a 200 the backend calls public is kept.
      await portal("/api/tokens/missing/icon");
      expect([...kept.keys()].filter((key) => key.includes("missing"))).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lets an embedding page load a public icon as a CSS mask, without credentials", async () => {
    for (const path of ["/api/tokens/usdc/icon", "/api/packages/acme%2Ffeed/icon"]) {
      const icon = await portal(path, { headers: { origin: "https://partner.example" } });
      expect(icon.status).toBe(200);
      expect(icon.headers.get("access-control-allow-origin")).toBe("*");
      expect(icon.headers.get("access-control-allow-credentials")).toBeNull();
    }
  });

  it("serves discovery and the public catalog credential-free", async () => {
    const catalog = await portal("/.well-known/api-catalog", {
      headers: { cookie: "session=user" },
    });
    expect(catalog.status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/.well-known/api-catalog`);
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(catalog.headers.get("access-control-allow-origin")).toBe("*");

    const models = await portal(
      "/api/public/catalog/models?agent=acme%2Ftrader",
    );
    expect(models.status).toBe(200);
    expect(await models.json()).toEqual(["gpt", "claude"]);
    expect(models.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/);
    expect(models.headers.get("cdn-cache-control")).toContain("max-age=1800");
    expect(models.headers.get("access-control-allow-origin")).toBe("*");
    expect(await (await portal("/api/public/catalog/secrets")).json()).toEqual({
      error: "not_found",
    });

    // A redirecting backend is unavailable; the edge never follows it, and
    // workerd offers no "error" redirect mode to refuse it with.
    redirectPackages = true;
    const redirected = await portal("/api/public/catalog/packages");
    redirectPackages = false;
    expect(redirected.status).toBe(502);
    expect(await redirected.json()).toEqual({ error: "catalog_unavailable" });
    for (const removed of ["apps", "skills"])
      expect(
        (await portal(`/api/public/catalog/${removed}`)).status,
        removed,
      ).toBe(404);
  });

  it("answers preflight for moved routes without credentials", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "OPTIONS",
      headers: { "access-control-request-method": "POST" },
      origin: PARTNER,
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("access-control-allow-methods")).toBe(
      "GET, POST, PATCH, DELETE, OPTIONS",
    );
    expect(response.headers.get("access-control-allow-headers")).toContain(
      "Payment-Signature",
    );
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("fails closed as a server fault when the session store is down", async () => {
    account.failedLookups = Infinity;
    const response = await portal("/v1/agent/sessions", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    expect(response.status).toBe(500);
    expect(seen).toHaveLength(0);
  });

  it("forwards a signature once when one session lookup fails", async () => {
    account.failedLookups = 1;
    const body = JSON.stringify({ kind: "signed", payloads: ["0xsigned"] });
    const response = await portal(
      "/api/commits/4073290d-69b2-4118-88a4-7907033f4831/manual",
      {
        method: "POST",
        headers: { cookie: "session=user", "content-type": "application/json" },
        body,
        origin: PORTAL,
      },
    );
    expect(response.status).toBe(200);
    expect(account.lookups).toBe(2);
    expect(seen).toHaveLength(1);
    expect(seen[0].body).toBe(body);
  });
});

describe("portal surface: host selection", () => {
  it("leaves api hosts on the routing core", async () => {
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/api/thread/models", {
        headers: { cookie: "session=user" },
      }),
      { ...env, BACKEND_ORIGINS: BACKEND },
      world,
    );
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(0);
    expect(account.lookups).toBe(0);
  });

  it("decodes nothing it did not mint: the upstream bearer is a fresh edge JWT per request", async () => {
    await portal("/v1/agent/sessions", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
    });
    const first = decodeJwt(seen[0].headers.authorization.slice(7));
    expect(first.iss).toBe("aomi-edge");
  });
});

/** Callers by name: how each one presents itself to the edge. */
async function caller(
  name: string,
): Promise<{ headers: Record<string, string>; origin?: string }> {
  switch (name) {
    case "portal user":
      return { headers: { cookie: "session=user" }, origin: PORTAL };
    case "portal guest":
      return { headers: { cookie: "session=guest" }, origin: PORTAL };
    case "CLI session":
      return { headers: { authorization: "Bearer user" } };
    case "widget user":
      return {
        headers: { authorization: "Bearer aomi_wst_user" },
        origin: PARTNER,
      };
    case "widget guest":
      return {
        headers: { authorization: "Bearer aomi_wst_guest" },
        origin: PARTNER,
      };
    case "OAuth user":
      return {
        headers: {
          authorization: `Bearer ${await oauthToken({ sub: "user", scope: "aomi:execute", aud: `${PORTAL}/v1/agent` })}`,
        },
      };
    case "OAuth guest":
      return {
        headers: {
          authorization: `Bearer ${await oauthToken({ sub: "guest", guest: true, scope: "aomi:execute", aud: `${PORTAL}/v1/agent` })}`,
        },
      };
    default:
      throw new Error(name);
  }
}

async function call(name: string, method: string, path: string) {
  const { headers, origin } = await caller(name);
  const body = method === "GET" ? undefined : "{}";
  return portal(path, {
    method,
    origin,
    headers: {
      ...headers,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body,
  });
}

describe("portal surface: the backend bearer says who is calling", () => {
  it.each([
    ["portal user", { auth_source: "session", principal_class: "user" }],
    ["portal guest", { auth_source: "session", principal_class: "guest" }],
    ["CLI session", { auth_source: "cli_session", principal_class: "user" }],
    ["widget user", { auth_source: "widget", principal_class: "user" }],
    ["widget guest", { auth_source: "widget", principal_class: "guest" }],
    [
      "OAuth user",
      { auth_source: "oauth", principal_class: "user", client_id: "client-1" },
    ],
  ])("%s", async (name, claims) => {
    const response = await call(name, "GET", "/v1/commits/c-1");
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/v1/commits/c-1`);
    const { payload } = await upstreamBearer(seen[0]);
    expect(payload).toMatchObject({
      aud: "aomi-backend",
      role: "user",
      ...claims,
    });
    // No scope: the backend reads a scope-less aomi-edge bearer as first-party by its auth_source.
    expect(payload.scope).toBeUndefined();
    if (!("client_id" in claims)) expect(payload.client_id).toBeUndefined();
  });

  it("names the widget on the agent API too, so its chats are never recorded as portal chats", async () => {
    await call("widget user", "GET", "/v1/agent/sessions");
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      aud: "aomi-api-server",
      auth_source: "widget",
    });
    await call("CLI session", "GET", "/v1/agent/sessions");
    expect((await upstreamBearer(seen[1])).payload).toMatchObject({
      auth_source: "cli_session",
    });
  });
});

describe("portal surface: wallets, agent wallets and connection ask modes", () => {
  const READS = ["/v1/account/wallets", "/v1/account/agent-wallets", "/v1/account/agent-wallets/g-1/balances"];
  const PORTAL_ONLY = [
    ["POST", "/v1/account/agent-wallets/g-1/withdraw"],
    ["PUT", "/v1/account/pause-all"],
    ["PUT", "/v1/account/connection-settings/portal"],
    ["PUT", "/v1/account/connections/oauth%3Acodex/wallets"],
    ["POST", "/v1/account/link/telegram/preview"],
    ["POST", "/v1/account/link/telegram/confirm"],
    ["POST", "/v1/account/link/telegram/cancel"],
  ] as const;

  it.each(READS)(
    "reads %s from the backend for any session and an OAuth aomi:read grant",
    async (path) => {
      for (const name of [
        "portal user",
        "widget user",
        "CLI session",
        "OAuth user",
      ]) {
        expect((await call(name, "GET", path)).status).toBe(200);
      }
      expect(seen.map((record) => record.url)).toEqual(
        Array(4).fill(`${BACKEND}${path}`),
      );
      expect(seen.every((record) => record.headers.cookie === undefined)).toBe(
        true,
      );
      const rungless = await oauthToken({
        sub: "user",
        scope: "offline_access",
        aud: `${PORTAL}/v1/agent`,
      });
      const refused = await portal(path, {
        headers: { authorization: `Bearer ${rungless}` },
      });
      expect(refused.status).toBe(403);
      expect(seen).toHaveLength(4);
    },
  );

  it.each(PORTAL_ONLY)(
    "lets only a signed-in portal session %s %s",
    async (method, path) => {
      const ok = await call("portal user", method, path);
      expect(ok.status).toBe(200);
      expect(seen[0]).toMatchObject({ url: `${BACKEND}${path}`, method });
      expect((await upstreamBearer(seen[0])).payload).toMatchObject({
        auth_source: "session",
        principal_class: "user",
      });
      for (const name of [
        "portal guest",
        "CLI session",
        "widget user",
        "widget guest",
      ]) {
        const refused = await call(name, method, path);
        expect([name, refused.status, await refused.json()]).toEqual([
          name,
          403,
          { error: "portal_session_required" },
        ]);
      }
      // An OAuth grant never reaches a Portal-only route.
      expect((await call("OAuth user", method, path)).status).toBe(401);
      expect(seen).toHaveLength(1);
    },
  );

  it.each([
    ["POST", "/v1/account/agent-wallets"],
    ["PATCH", "/v1/account/agent-wallets/g-1"],
  ] as const)(
    "lets a portal session or an aomi:act grant %s %s",
    async (method, path) => {
      for (const name of ["portal user", "OAuth user"])
        expect((await call(name, method, path)).status).toBe(200);
      expect(seen.map((record) => record.url)).toEqual(
        Array(2).fill(`${BACKEND}${path}`),
      );
      for (const name of ["CLI session", "widget user", "portal guest"]) {
        const refused = await call(name, method, path);
        expect([name, refused.status]).toEqual([name, 403]);
      }
      const reader = await oauthToken({
        sub: "user",
        scope: "aomi:read",
        aud: `${PORTAL}/v1/agent`,
      });
      const refused = await portal(path, {
        method,
        headers: {
          authorization: `Bearer ${reader}`,
          "content-type": "application/json",
        },
        body: "{}",
      });
      expect(refused.status).toBe(403);
      expect(seen).toHaveLength(2);
    },
  );

  it("refuses a cross-site cookie write before forwarding", async () => {
    const response = await portal("/v1/account/pause-all", {
      method: "PUT",
      headers: { cookie: "session=user", "content-type": "application/json" },
      origin: "https://evil.example",
      body: "{}",
    });
    expect(response.status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it.each([
    ["POST", "/v1/account/wallets"],
    ["PATCH", "/v1/account/agent-wallets"],
    ["POST", "/v1/account/agent-wallets/g-1"],
    ["GET", "/v1/account/agent-wallets/g-1/withdraw"],
    ["GET", "/v1/account/connections/portal/wallets"],
    ["GET", "/v1/account/pause-all"],
    ["GET", "/v1/account/link/telegram/confirm"],
  ] as const)(
    "answers %s %s with 404 before identifying the caller",
    async (method, path) => {
      const response = await call("portal user", method, path);
      expect(response.status).toBe(404);
      expect(seen).toHaveLength(0);
      expect(account.lookups).toBe(0);
    },
  );

  it("serves the connections list and disconnects itself (the account graph), never the pages upstream", async () => {
    for (const [method, path] of [
      ["GET", "/v1/account/connections"],
      ["DELETE", "/v1/account/connections/oauth/client-1"],
      ["DELETE", "/v1/account/connections/telegram"],
      ["PATCH", "/v1/account/wallets/w-1"],
    ] as const)
      await call("portal user", method, path);
    expect(seen.filter((record) => record.url.startsWith(UPSTREAM))).toEqual(
      [],
    );
  });

  it("lets a CLI or OAuth login switch its own thread's wallet with aomi:act", async () => {
    for (const name of ["portal user", "CLI session", "OAuth user"])
      expect((await call(name, "PUT", "/api/thread/wallet")).status).toBe(200);
    const rungless = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
    });
    const refused = await portal("/api/thread/wallet", {
      method: "PUT",
      headers: { authorization: `Bearer ${rungless}` },
      body: "{}",
    });
    expect(refused.status).toBe(403);
    expect(seen).toHaveLength(3);
  });
});

describe("portal surface: wallet policies", () => {
  const READS = ["/v1/account/agent-wallets/g-1/policy", "/v1/account/policy/catalog", "/v1/account/policy-changes/ch-1"];
  const WRITES = [
    "/v1/account/agent-wallets/g-1/policy",
    "/v1/account/agent-wallets/g-1/policy/enforcement/swig/prepare",
    "/v1/account/agent-wallets/g-1/policy/enforcement/swig/confirm",
    "/v1/account/policy-changes/ch-1/approve",
    "/v1/account/policy-changes/ch-1/decline",
  ];
  const approve = (headers: Record<string, string>, body: unknown) =>
    portal("/v1/account/policy-changes/ch-1/approve", {
      method: "POST",
      origin: "authorization" in headers ? undefined : PORTAL,
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it.each(READS)(
    "reads %s from the backend for any session and an OAuth aomi:read grant",
    async (path) => {
      for (const name of [
        "portal user",
        "widget user",
        "CLI session",
        "OAuth user",
      ])
        expect((await call(name, "GET", path)).status).toBe(200);
      expect(seen.map((record) => record.url)).toEqual(
        Array(4).fill(`${BACKEND}${path}`),
      );
      const rungless = await oauthToken({
        sub: "user",
        scope: "offline_access",
        aud: `${PORTAL}/v1/agent`,
      });
      expect(
        (
          await portal(path, {
            headers: { authorization: `Bearer ${rungless}` },
          })
        ).status,
      ).toBe(403);
      expect(seen).toHaveLength(4);
    },
  );

  it.each(WRITES)("lets the portal session and a CLI session POST %s, and nobody else", async (path) => {
    for (const [name, source] of [
      ["portal user", "session"],
      ["CLI session", "cli_session"],
    ] as const) {
      expect((await call(name, "POST", path)).status).toBe(200);
      const record = seen.at(-1)!;
      expect(record).toMatchObject({ url: `${BACKEND}${path}`, method: "POST" });
      expect((await upstreamBearer(record)).payload).toMatchObject({ auth_source: source, principal_class: "user" });
    }
    for (const name of ["portal guest", "widget user", "widget guest"]) {
      const refused = await call(name, "POST", path);
      expect([name, refused.status, await refused.json()]).toEqual([name, 403, { error: "owner_session_required" }]);
    }
    // An OAuth grant never reaches a policy change.
    expect((await call("OAuth user", "POST", path)).status).toBe(401);
    expect(seen).toHaveLength(2);
  });

  it("lets an aomi:act grant propose a change, and never an aomi:read one", async () => {
    const path = "/v1/account/agent-wallets/g-1/policy/propose";
    expect((await call("OAuth user", "POST", path)).status).toBe(200);
    expect(seen[0]).toMatchObject({ url: `${BACKEND}${path}`, method: "POST" });
    const rungless = await oauthToken({ sub: "user", scope: "aomi:read", aud: `${PORTAL}/v1/agent` });
    const refused = await portal(path, { method: "POST", headers: { authorization: `Bearer ${rungless}`, "content-type": "application/json" }, body: "{}" });
    expect(refused.status).toBe(403);
    expect((await call("OAuth user", "GET", path)).status).toBe(404);
    expect(seen).toHaveLength(1);
  });

  it("forwards the approval body and its signature unchanged", async () => {
    expect(
      (await approve({ cookie: "session=user" }, { signature: "0xsigned" }))
        .status,
    ).toBe(200);
    expect(seen[0].body).toBe(JSON.stringify({ signature: "0xsigned" }));
  });

  it("asks an old portal sign-in to sign in again before a click approves", async () => {
    account.sessionAgeMs = 10 * 60_000 + 1_000;
    const stale = await approve({ cookie: "session=user" }, {});
    expect([stale.status, await stale.json()]).toEqual([
      403,
      { error: "login_stale" },
    ]);
    // No creation time on the session row reads as stale, never as fresh.
    account.sessionAgeMs = null;
    expect((await approve({ cookie: "session=user" }, {})).status).toBe(403);
    // An empty signature is no signature.
    account.sessionAgeMs = 60 * 60_000;
    expect(
      (await approve({ cookie: "session=user" }, { signature: "" })).status,
    ).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it("lets a sign-in within ten minutes approve with a click", async () => {
    account.sessionAgeMs = 9 * 60_000;
    expect((await approve({ cookie: "session=user" }, {})).status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it("holds a session sent as a bearer to the same recent sign-in", async () => {
    // The bearer is the cookie's own token, so an old one gets no way round.
    account.sessionAgeMs = 24 * 60 * 60_000;
    const stale = await approve({ authorization: "Bearer user" }, {});
    expect([stale.status, await stale.json()]).toEqual([
      403,
      { error: "login_stale" },
    ]);
    expect(seen).toHaveLength(0);
    account.sessionAgeMs = 9 * 60_000;
    expect((await approve({ authorization: "Bearer user" }, {})).status).toBe(
      200,
    );
    expect(seen).toHaveLength(1);
  });

  it("exempts a wallet signature from the recent sign-in", async () => {
    account.sessionAgeMs = 24 * 60 * 60_000;
    expect(
      (await approve({ cookie: "session=user" }, { signature: "0xsigned" }))
        .status,
    ).toBe(200);
    expect(
      (
        await approve(
          { authorization: "Bearer user" },
          { signature: "0xsigned" },
        )
      ).status,
    ).toBe(200);
    // Declining and filing a change take power away or wait for the admin: any age.
    expect((await call("portal user", "POST", "/v1/account/policy-changes/ch-1/decline")).status).toBe(200);
    expect((await call("portal user", "POST", "/v1/account/agent-wallets/g-1/policy")).status).toBe(200);
    expect(seen).toHaveLength(4);
  });

  it.each([
    ["PUT", "/v1/account/agent-wallets/g-1/policy"],
    ["POST", "/v1/account/policy/catalog"],
    ["POST", "/v1/account/policy-changes/ch-1"],
    ["GET", "/v1/account/policy-changes/ch-1/approve"],
  ] as const)("answers %s %s with 404 before identifying the caller", async (method, path) => {
    expect((await call("portal user", method, path)).status).toBe(404);
    expect(seen).toHaveLength(0);
    expect(account.lookups).toBe(0);
  });
});

it.each(["renew", "dismiss"])("forwards %s only for a specific schedule request", async (action) => {
  const path = `/v1/account/schedules/job-1/requests/run-2/${action}`;
  for (const name of ["portal user", "OAuth user"])
    expect((await call(name, "POST", path)).status).toBe(200);
  expect((await call("portal user", "POST", `/v1/account/schedules/job-1/${action}`)).status).toBe(404);
  expect(seen.map((record) => record.url)).toEqual(Array(2).fill(`${BACKEND}${path}`));
});

describe("portal surface: thread-less commits", () => {
  it.each([
    "/v1/commits/c-1/sign",
    "/v1/commits/c-1/broadcast",
    "/v1/commits/c-1/attempts",
    "/v1/commits/c-1/attempts/a-1/report",
    "/v1/commits/c-1/reject",
  ])("forwards POST %s with aomi:act", async (path) => {
    expect((await call("widget user", "POST", path)).status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}${path}`);
    const rungless = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
    });
    expect(
      (
        await portal(path, {
          method: "POST",
          headers: { authorization: `Bearer ${rungless}` },
          body: "{}",
        })
      ).status,
    ).toBe(403);
    expect(seen).toHaveLength(1);
  });

  it.each(["portal user", "CLI session", "OAuth user"])(
    "lets a %s approve",
    async (name) => {
      expect((await call(name, "POST", "/v1/commits/c-1/approve")).status).toBe(
        200,
      );
      expect(seen[0].url).toBe(`${BACKEND}/v1/commits/c-1/approve`);
    },
  );

  it("never lets an OAuth guest approve: a guest grant holds no aomi:execute", async () => {
    expect((await call("OAuth guest", "POST", "/v1/commits/c-1/approve")).status).toBe(403);
    expect(seen).toHaveLength(0);
  });

  it.each(["portal guest", "widget user", "widget guest"])(
    "never lets a %s approve",
    async (name) => {
      const response = await call(name, "POST", "/v1/commits/c-1/approve");
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        code: "commit_approval_forbidden",
        status: 403,
      });
      expect(seen).toHaveLength(0);
    },
  );

  it("requires a principal and knows no other actions", async () => {
    expect((await portal("/v1/commits/c-1")).status).toBe(401);
    expect((await call("portal user", "POST", "/v1/commits/c-1")).status).toBe(
      404,
    );
    expect(
      (await call("portal user", "GET", "/v1/commits/c-1/approve")).status,
    ).toBe(404);
    expect(seen).toHaveLength(0);
  });
});

describe("portal surface: the /v1 sign-in and agent-locked MCP", () => {
  it("takes a /v1 token on REST, narrowed to the route's scopes, and never on MCP", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read account:packages:read offline_access",
      aud: `${PORTAL}/v1`,
    });
    const headers = { authorization: `Bearer ${token}` };
    expect((await portal("/v1/agent/sessions", { headers })).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      scope: "aomi:read",
      resource: `${PORTAL}/v1/agent`,
    });
    expect((await portal("/v1/account/packages", { headers })).status).toBe(
      200,
    );
    expect((await upstreamBearer(seen[1])).payload).toMatchObject({
      scope: "account:packages:read",
      resource: `${PORTAL}/v1/account`,
    });
    expect((await portal("/v1/account/wallets", { headers })).status).toBe(200);
    // A scope the token lacks is still refused.
    expect(
      (await portal("/v1/agent/chat", { method: "POST", headers, body: "{}" }))
        .status,
    ).toBe(403);
    const mcp = await portal("/v1/mcp", {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(mcp.status).toBe(401);
    expect(seen).toHaveLength(3);
  });

  it("holds a /v1 guest token to the route's own guest ceiling", async () => {
    const token = await oauthToken({
      sub: "guest",
      guest: true,
      scope: "aomi:read account:packages:read",
      aud: `${PORTAL}/v1`,
    });
    // On /v1/agent the account scope is dropped, so the guest reads.
    expect(
      (
        await portal("/v1/agent/sessions", {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(200);
    // On /v1/account it is kept, and a guest may not carry it.
    expect(
      (
        await portal("/v1/account/packages", {
          headers: { authorization: `Bearer ${token}` },
        })
      ).status,
    ).toBe(403);
  });

  it("forwards an agent-locked MCP grant for /v1/mcp/<publisher>/<name> with unified MCP scopes", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/mcp/aomi/hoodit`,
    });
    const response = await portal("/v1/mcp/aomi/hoodit", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: '{"jsonrpc":"2.0","method":"tools/list","id":1}',
    });
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/v1/mcp/aomi/hoodit`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      scope: "aomi:read",
      resource: `${PORTAL}/v1/mcp/aomi/hoodit`,
      auth_source: "oauth",
    });
  });

  it("locks agent MCP to its own path: another resource's token and bad names fail", async () => {
    for (const aud of [
      `${PORTAL}/v1/mcp`,
      `${PORTAL}/v1/mcp/aomi/other`,
      `${PORTAL}/v1`,
    ]) {
      const token = await oauthToken({
        sub: "user",
        scope: "aomi:read",
        aud,
      });
      const response = await portal("/v1/mcp/aomi/hoodit", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: "{}",
      });
      expect(response.status).toBe(401);
    }
    const anonymous = await portal("/v1/mcp/aomi/hoodit", {
      method: "POST",
      body: "{}",
    });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toBe(
      `Bearer error="invalid_token", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/mcp/aomi/hoodit", scope="aomi:read aomi:act aomi:execute offline_access"`,
    );
    const badName = await portal("/v1/mcp/Bad.Agent/hoodit", {
      method: "POST",
      body: "{}",
    });
    expect(badName.status).toBe(404);
    expect(await badName.json()).toEqual({ error: "agent_not_found" });
    expect(seen).toHaveLength(0);
  });
});

describe("portal surface: removed routes", () => {
  it.each([
    ["POST", "/api/delegation/privy/begin"],
    ["GET", "/api/widget/v1/execution-profile"],
    ["PUT", "/api/widget/v1/aa-accounts/8453"],
    ["POST", "/api/widget/v1/signing-requests/sign%3Aabc"],
  ] as const)("no longer serves %s %s at the edge", async (method, path) => {
    const response = await call("portal user", method, path);
    expect(((await response.json()) as { tag: string }).tag).toBe("vercel");
    expect(seen.every((record) => !record.url.startsWith(BACKEND))).toBe(true);
  });
});

describe("portal transport aliases retain canonical OAuth identity", () => {
  const alias = "https://alias.example";
  const aliasEnv = {
    ...env,
    BETTER_AUTH_URL: PORTAL,
    PORTAL_HOSTS: "portal.example,alias.example",
  };
  const call = (path: string, init: RequestInit = {}) =>
    handleRequest(new Request(`${alias}${path}`, init), aliasEnv, world);

  it("uses the canonical resource and issuer while keeping the actual browser origin", () => {
    const ctx = portalContext(
      new Request(`${alias}/v1/agent/sessions`),
      aliasEnv,
      world,
    )!;
    expect(ctx.portalOrigin).toBe(alias);
    expect(ctx.resources.portalOrigin).toBe(PORTAL);
    expect(ctx.resources.authorizationServerIssuer).toBe(ISSUER);
    expect(
      portalContext(
        new Request("https://unlisted.example/v1/agent"),
        aliasEnv,
        world,
      ),
    ).toBeNull();
  });

  it("discovers canonical protected-resource metadata through the alias", async () => {
    vi.stubEnv("BETTER_AUTH_URL", PORTAL);
    try {
      const response = await call(
        "/.well-known/oauth-protected-resource/v1/agent",
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        resource: `${PORTAL}/v1/agent`,
        authorization_servers: [ISSUER],
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("accepts canonical tokens on the alias without accepting another resource", async () => {
    const good = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
    });
    expect(
      (
        await call("/v1/agent/sessions", {
          headers: { authorization: `Bearer ${good}` },
        })
      ).status,
    ).toBe(200);
    const wrongIssuer = await new SignJWT(decodeJwt(good))
      .setProtectedHeader({ alg: "EdDSA", kid: "portal-1" })
      .setIssuer(`${alias}/api/auth`)
      .sign(portalKey.privateKey);
    expect(
      (
        await call("/v1/agent/sessions", {
          headers: { authorization: `Bearer ${wrongIssuer}` },
        })
      ).status,
    ).toBe(401);
    const wrong = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${alias}/v1/agent`,
    });
    expect(
      (
        await call("/v1/agent/sessions", {
          headers: { authorization: `Bearer ${wrong}` },
        })
      ).status,
    ).toBe(401);
  });

  it("keeps DPoP bound to the actual alias URL", async () => {
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await oauthToken({
      sub: "user",
      scope: "aomi:read",
      aud: `${PORTAL}/v1/agent`,
      cnf: { jkt: await calculateJwkThumbprint(jwk) },
    });
    const proof = async (htu: string) =>
      new SignJWT({
        htm: "GET",
        htu,
        jti: crypto.randomUUID(),
        ath: Buffer.from(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(token),
          ),
        ).toString("base64url"),
      })
        .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk })
        .setIssuedAt()
        .sign(pair.privateKey);
    const headers = async (host: string) => ({
      authorization: `DPoP ${token}`,
      dpop: await proof(`${host}/v1/agent/sessions`),
    });
    expect(
      (await call("/v1/agent/sessions", { headers: await headers(alias) }))
        .status,
    ).toBe(200);
    expect(
      (await call("/v1/agent/sessions", { headers: await headers(PORTAL) }))
        .status,
    ).toBe(401);
  });
});

describe("dedicated agent MCP host", () => {
  const origin = "https://mcp.example";
  const resource = origin + "/";
  const bindings = { ...env, AGENT_MCP_HOST: "mcp.example", BETTER_AUTH_URL: PORTAL };
  const call = (url: string, init?: RequestInit) => handleRequest(new Request(url, init), bindings, world);

  it.each(["initialize", "server/discover", "tools/list"])("challenges an anonymous %s on the root and on an agent", async (method) => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method });
    for (const path of ["", "aomi/hoodit"]) {
      const response = await call(resource + path, { method: "POST", body });
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(
        `Bearer error="invalid_token", resource_metadata="${origin}/.well-known/oauth-protected-resource${path && `/${path}`}", scope="aomi:read aomi:act aomi:execute offline_access"`,
      );
    }
    expect(seen).toHaveLength(0);
  });

  it("challenges a tokenless cap tool that api-server refuses", async () => {
    const fetchImpl: FetchLike = async () => Response.json({ error: { code: "unauthorized" } }, { status: 401 });
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "aomi_read", arguments: { kind: "sessions" } } });
    const response = await handleRequest(new Request(resource, { method: "POST", body }), bindings, fetchImpl);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(`resource_metadata="${origin}/.well-known/oauth-protected-resource"`);
  });

  const BROWSER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

  it.each([
    ["https://aomi.chat", "mcp.aomi.dev"],
    ["https://staging.aomi.chat", "mcp-staging.aomi.dev"],
    ["https://rc.aomi.chat", "mcp-rc.aomi.dev"],
  ])("sends a browser to the connection guide on %s", async (portalOrigin, host) => {
    const hosted = { ...bindings, AGENT_MCP_HOST: host, BETTER_AUTH_URL: portalOrigin };
    for (const path of ["/", "/aomi/hoodit"])
      for (const method of ["GET", "HEAD"]) {
        const response = await handleRequest(
          new Request(`https://${host}${path}`, { method, headers: { accept: BROWSER } }), hosted, world);
        expect(response.status).toBe(302);
        expect(response.headers.get("location")).toBe(`${portalOrigin}/?connect=open`);
        expect(response.headers.get("cache-control")).toBe("no-store");
      }
    expect(seen).toHaveLength(0);
  });

  it("answers everything but a browser's page load as before", async () => {
    for (const path of ["", "aomi/hoodit"]) {
      for (const accept of ["text/event-stream", "application/json, text/event-stream", "text/html, text/event-stream", "*/*"]) {
        const stream = await call(resource + path, { headers: { accept } });
        expect(stream.status).toBe(404);
        expect(await stream.json()).toEqual({ error: { code: "not_found", message: "Not found" } });
      }
      const post = await call(resource + path, {
        method: "POST", headers: { accept: BROWSER }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
      });
      expect(post.status).toBe(401);
      const metadata = await call(`${origin}/.well-known/oauth-protected-resource${path && `/${path}`}`, { headers: { accept: BROWSER } });
      expect(metadata.status).toBe(200);
      expect(await metadata.json()).toMatchObject({ resource: resource + path });
    }
    for (const path of ["/.well-known/oauth-authorization-server", "/authorize", "/pipeline"])
      expect((await call(origin + path, { headers: { accept: BROWSER } })).status).toBe(404);
  });

  it("forwards public tools anonymously and refuses legacy scopes on the root", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "aomi_search", arguments: {} } });
    expect((await call(resource, { method: "POST", body })).status).toBe(200);
    expect(seen[0].url).toBe(AGENT + "/v1/mcp");
    expect(seen[0].headers.authorization).toBeUndefined();
    const token = await oauthToken({ sub: "user", scope: "mcp:agent", aud: resource });
    const read = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "aomi_read", arguments: { kind: "wallets" } } });
    const denied = await call(resource, { method: "POST", body: read, headers: { authorization: `Bearer ${token}` } });
    expect([401, 403]).toContain(denied.status);
    expect(seen).toHaveLength(1);
  });

  it("advertises its own resource and the portal issuer and exposes only MCP", async () => {
    const metadata = origin + "/.well-known/oauth-protected-resource";
    const denied = await call(resource, { method: "POST" });
    expect(denied.status).toBe(401);
    expect(denied.headers.get("www-authenticate")).toContain(`resource_metadata="${metadata}"`);
    expect(await (await call(metadata)).json()).toMatchObject({ resource, authorization_servers: [ISSUER] });
    for (const path of ["/api/auth", "/.well-known/oauth-authorization-server"]) {
      expect((await call(origin + path)).status).toBe(404);
    }
  });

  it.each([["/", "/v1/mcp", "aomi:read"]])("requires the transport's exact audience and forwards to the existing Rust route (%s)", async (path, backendPath, scope) => {
    const resource = origin + path;
    const legacy = PORTAL + backendPath;
    const post = async (url: string, aud: string) => {
      const token = await oauthToken({ sub: "user", scope, aud });
      return call(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" });
    };
    expect((await post(resource, legacy)).status).toBe(401);
    expect((await post(legacy, resource)).status).toBe(404);
    expect((await post(resource, resource)).status).toBe(200);
    expect(seen[0].url).toBe(AGENT + backendPath);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ resource: legacy, scope });
  });

  it("checks each tool's scope with its own resource metadata", async () => {
    const token = await oauthToken({ sub: "user", scope: "aomi:read", aud: resource });
    const post = (name: string) =>
      call(resource, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }),
      });
    const denied = await post("aomi_chat");
    expect(denied.status).toBe(403);
    expect(denied.headers.get("www-authenticate")).toContain(
      `error="insufficient_scope", scope="aomi:act", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
    );
    expect(seen).toHaveLength(0);
    expect((await post("aomi_read")).status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it("serves agent-locked MCP at /<publisher>/<name> on the MCP host and forwards to /v1/mcp/<publisher>/<name>", async () => {
    const agentUrl = `${origin}/aomi/hoodit`;
    const metadataUrl = `${origin}/.well-known/oauth-protected-resource/aomi/hoodit`;
    expect(await (await call(metadataUrl)).json()).toMatchObject({
      resource: agentUrl,
      authorization_servers: [ISSUER],
    });
    const token = await oauthToken({ sub: "user", scope: "aomi:read", aud: agentUrl });
    const ok = await call(agentUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "aomi_read", arguments: {} } }),
    });
    expect(ok.status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/v1/mcp/aomi/hoodit`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      resource: `${PORTAL}/v1/mcp/aomi/hoodit`,
      scope: "aomi:read",
    });
    const denied = await call(agentUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "aomi_chat", arguments: {} } }),
    });
    expect(denied.status).toBe(403);
    expect(denied.headers.get("www-authenticate")).toBe(
      `Bearer error="insufficient_scope", scope="aomi:act", resource_metadata="${metadataUrl}"`,
    );
    expect((await call(`${PORTAL}/v1/mcp/aomi/hoodit`, { method: "POST", body: "{}" })).status).toBe(404);
  });

  it("forwards a paid per-agent call on the MCP scopes alone, like the root", async () => {
    // payments:submit is not grantable on an MCP resource; api-server adds it
    // downstream once it admits the payment, on the root and per-agent alike.
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "aomi_chat", arguments: {} } });
    for (const url of [resource, `${origin}/aomi/hoodit`]) {
      const token = await oauthToken({ sub: "user", scope: "aomi:read aomi:act", aud: url });
      const response = await call(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "payment-signature": "sig" },
        body,
      });
      expect(response.status).toBe(200);
      expect(seen.at(-1)!.headers["payment-signature"]).toBe("sig");
    }
    expect(seen).toHaveLength(2);
  });
});

describe("Pipeline REST scopes", () => {
  const commit = "/v1/pipeline/evm/commits/00000000-0000-0000-0000-000000000001";
  const send = async (method: string, path: string, scope: string) =>
    portal(path, {
      method,
      headers: {
        authorization: `Bearer ${await oauthToken({ sub: "user", scope, aud: `${PORTAL}/v1/pipeline` })}`,
        "content-type": "application/json",
      },
      ...(method === "POST" ? { body: "{}" } : {}),
    });

  it.each([
    "/v1/pipeline/evm/build",
    "/v1/pipeline/evm/stage",
    "/v1/pipeline/evm/simulate",
    "/v1/pipeline/evm/commit",
    "/v1/pipeline/svm/build",
    "/v1/pipeline/svm/stage",
    "/v1/pipeline/svm/simulate",
    "/v1/pipeline/svm/commit",
    "/v1/pipeline/operations/evm_stage_tx",
    "/v1/pipeline/packages/aomi%2Ferc20/operations/transfer",
    `${commit}/manual`,
    `${commit}/wallet-attempts`,
  ])("mints aomi:execute for POST %s and refuses less", async (path) => {
    for (const scope of ["offline_access", "aomi:read", "aomi:act"]) {
      const refused = await send("POST", path, scope);
      expect(refused.status, scope).toBe(403);
      expect(refused.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
    }
    expect(seen).toHaveLength(0);
    expect((await send("POST", path, "aomi:execute")).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("aomi:execute");
  });

  it("forwards a paid retry for a grant holding execute and payments:submit", async () => {
    const retry = async (scope: string) =>
      portal("/v1/pipeline/evm/build", {
        method: "POST",
        headers: {
          authorization: `Bearer ${await oauthToken({ sub: "user", scope, aud: `${PORTAL}/v1/pipeline` })}`,
          "content-type": "application/json",
          "payment-signature": "sig",
        },
        body: "{}",
      });
    for (const scope of ["aomi:execute", "aomi:act payments:submit"])
      expect((await retry(scope)).status, scope).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await retry("aomi:execute payments:submit")).status).toBe(200);
    expect(seen[0].headers["payment-signature"]).toBe("sig");
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("aomi:execute payments:submit");
  });

  const sessions = {
    "portal user": { headers: { cookie: "session=user" }, origin: PORTAL },
    "CLI session": { headers: { authorization: "Bearer user" } },
    "portal guest": { headers: { cookie: "session=guest" }, origin: PORTAL },
    "guest bearer": { headers: { authorization: "Bearer guest" } },
    "widget guest": { headers: { authorization: "Bearer aomi_wst_guest" }, origin: PARTNER },
    "widget user": { headers: { authorization: "Bearer aomi_wst_user" }, origin: PARTNER },
  };
  const sendAs = (name: keyof typeof sessions, method: string, path: string, extra: Record<string, string> = {}) => {
    const { headers, ...rest } = sessions[name];
    return portal(path, {
      ...rest,
      method,
      headers: { ...headers, "content-type": "application/json", ...extra },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
  };
  const steps = ["build", "stage", "simulate", "commit"].map((step) => `/v1/pipeline/evm/${step}`);
  const posts = [...steps, "/v1/pipeline/operations/evm_stage_tx", `${commit}/manual`];

  it.each(["portal user", "CLI session"] as const)("mints aomi:execute for a signed-in %s", async (name) => {
    for (const path of posts) {
      expect((await sendAs(name, "POST", path)).status, path).toBe(200);
      expect((await upstreamBearer(seen.at(-1)!)).payload).toMatchObject({
        scope: "aomi:execute",
        principal_class: "user",
      });
    }
    expect((await sendAs(name, "POST", posts[0], { "payment-signature": "sig" })).status).toBe(200);
    expect((await upstreamBearer(seen.at(-1)!)).payload.scope).toBe("aomi:execute payments:submit");
  });

  it.each(["portal guest", "guest bearer", "widget guest", "widget user"] as const)(
    "refuses every POST from a %s and still serves its reads",
    async (name) => {
      for (const path of posts) {
        const refused = await sendAs(name, "POST", path);
        expect(refused.status, path).toBe(403);
        expect(await refused.json()).toMatchObject({ error: { code: "insufficient_scope" } });
      }
      expect(seen).toHaveLength(0);
      for (const path of ["/v1/pipeline", "/v1/pipeline/operations", commit]) {
        expect((await sendAs(name, "GET", path)).status, path).toBe(200);
        expect((await upstreamBearer(seen.at(-1)!)).payload.scope).toBe("aomi:read");
      }
    },
  );

  it("refuses a guest OAuth grant, even one naming execute", async () => {
    for (const scope of ["aomi:act", "aomi:execute"]) {
      const token = await oauthToken({ sub: "guest", guest: true, scope, aud: `${PORTAL}/v1/pipeline` });
      const refused = await portal(posts[0], {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: "{}",
      });
      expect(refused.status, scope).toBe(403);
    }
    expect(seen).toHaveLength(0);
  });

  it("answers 401 to an anonymous call, paid or not, and to a project key", async () => {
    for (const headers of [
      {},
      { "payment-signature": "sig" },
      { authorization: `Bearer aomi_pk_${"1".repeat(64)}` },
    ] as Record<string, string>[])
      expect((await portal(posts[0], { method: "POST", headers, body: "{}" })).status).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it("reads a commit with aomi:read", async () => {
    expect((await send("GET", commit, "offline_access")).status).toBe(403);
    expect((await send("GET", commit, "aomi:read")).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("aomi:read");
  });
});

describe("Build REST OAuth", () => {
  const build = "/v1/builds/bld_" + "1".repeat(32);
  const budget = { microusd: 5000000, period: "day" };
  async function send(path: string, scope: string, options: { audience?: string; budget?: unknown; guest?: boolean } = {}) {
    const token = await oauthToken({
      sub: "user", scope, aud: PORTAL + (options.audience ?? "/v1/pipeline"),
      budget: options.budget, guest: options.guest,
    });
    return handleRequest(new Request("https://api.example" + path, {
      method: path === build ? "GET" : "POST",
      headers: { authorization: "Bearer " + token, "idempotency-key": "key",
        "x-aomi-grant-budget-microusd": "999999999", cookie: "session=user" },
    }), { ...env, BETTER_AUTH_URL: PORTAL }, world);
  }

  it.each([
    ["/v1/run", "aomi:read aomi:execute"],
    [build, "aomi:read"],
    [build + "/retrieve", "aomi:act"],
    [build + "/commit", "aomi:execute"],
  ])("exchanges a REST grant for the scope of %s", async (path, scope) => {
    const response = await send(path, "aomi:execute", { budget, audience: "/v1" });
    expect(response.status).toBe(200);
    const { payload } = await upstreamBearer(seen[0]);
    expect(payload).toMatchObject({ sub: "acct-user", auth_source: "oauth", scope, client_id: "client-1", resource: PORTAL + "/v1/pipeline" });
    expect(payload.grant_id).toBeUndefined();
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(seen[0].headers["x-aomi-grant-budget-microusd"]).toBe(scope.startsWith("aomi:read") ? undefined : "5000000");
  });
  it.each(["aomi:read", "aomi:act"])("forwards a run from a grant holding %s with aomi:read only", async (scope) => {
    expect((await send("/v1/run", scope)).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("aomi:read");
  });
  it("rejects cross-audience, guest, insufficient and unbudgeted grants before forwarding", async () => {
    expect((await send(build, "aomi:read", { audience: "/v1/mcp" })).status).toBe(401);
    expect((await send(build, "aomi:read", { guest: true })).status).toBe(401);
    expect((await send(build + "/commit", "aomi:act", { budget })).status).toBe(403);
    expect((await send(build + "/retrieve", "aomi:act")).status).toBe(403);
    expect(seen).toHaveLength(0);
  });
});

describe("server project keys",()=>{
 const path="/api/developer/projects";
 it("denies missing sessions, cross-origin writes, stale logins and bearer credentials",async()=>{
   const request={method:"POST",origin:PORTAL,headers:{cookie:"session=user","content-type":"application/json"},body:"{}"};
   expect((await portal(path)).status).toBe(401);
   expect((await portal(path,{...request,origin:"https://other.example"})).status).toBe(403);
   expect((await portal(path,{...request,headers:{authorization:"Bearer user"}})).status).toBe(403);
   account.sessionAgeMs=86400000;
   expect((await portal(path,request)).status).toBe(403);
   expect(seen).toHaveLength(0);
 });
 it("refuses browser, managed and mixed-payment project requests before forwarding",async()=>{
  for(const [suffix,extra] of [["commit",{}],["retrieve",{origin:PORTAL}],["retrieve",{"payment-signature":"proof"}]] as const){
    const res=await handleRequest(new Request("https://api.example/v1/builds/bld_"+"1".repeat(32)+"/"+suffix,{method:"POST",headers:{authorization:"Bearer aomi_pk_"+"1".repeat(64),...extra}}),env,world);
    expect(res.status).toBe(403);
  }
  expect(seen).toHaveLength(0);
 });
});

describe("Build account transport", () => {
  const buildOrigin = "https://build.example";
  const buildEnv = { ...env, BUILD_HOSTS: "build.example", BUILD_UPSTREAM_ORIGIN: UPSTREAM, BETTER_AUTH_URL: PORTAL + "/api/auth" };
  const call = (path: string, token?: string, method = "GET", origin = buildOrigin, body = "{}") => handleRequest(new Request(buildOrigin + path, {
    method, headers: { origin, ...(token ? { authorization: "Bearer " + token } : {}) },
    ...(method === "POST" ? { body } : {}),
  }), buildEnv, world);

  it("forwards draft reads as the Aomi account and strips browser credentials", async () => {
    const response = await call("/api/account/package-drafts?thread_id=t1", "user");
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(BACKEND + "/api/account/package-drafts?thread_id=t1");
    const bearer = seen[0].headers.authorization.slice(7);
    const { payload } = await jwtVerify(bearer, edgePublicKey, { audience: "aomi-backend" });
    expect(payload.sub).toBe("acct-user");
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(bearer).not.toBe("user");
  });

  it("accepts an Aomi account cookie but never a GitHub-only session", async () => {
    const url = buildOrigin + "/api/account/package-drafts/d1/revisions/2/bundle";
    const invoke = (cookie: string) => handleRequest(new Request(url, { headers: { cookie } }), buildEnv, world);
    expect((await invoke("aomi_github=github-session")).status).toBe(401);
    expect(seen).toEqual([]);
    expect((await invoke("session=user; aomi_github=github-session")).status).toBe(200);
    expect(seen[0].url).toBe(BACKEND + "/api/account/package-drafts/d1/revisions/2/bundle");
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it("rejects anonymous, guest and mutation requests before draft forwarding", async () => {
    expect((await call("/api/account/package-drafts")).status).toBe(401);
    expect((await call("/api/account/package-drafts", "guest")).status).toBe(403);
    expect((await call("/api/account/package-drafts", "user", "POST")).status).toBe(404);
    expect(seen).toEqual([]);
  });

  it("requires an account and matching origin to delete a reviewed draft", async () => {
    const path = "/api/account/package-drafts/d1/at/2";
    expect((await call(path, "guest", "DELETE")).status).toBe(403);
    expect((await call(path, "user", "DELETE", PORTAL)).status).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await call(path, "user", "DELETE")).status).toBe(200);
    expect(seen[0].url).toBe(BACKEND + path);
  });

  it("serves chat through the existing agent transport with canonical OAuth resources", async () => {
    const post = (agent: string, origin = buildOrigin) => call("/v1/agent/chat", "user", "POST", origin, JSON.stringify({agent, message:"Create"}));
    expect((await post("alice/helper", "https://untrusted.example")).status).toBe(403);
    expect(seen).toHaveLength(0);
    expect((await post("alice/helper")).status).toBe(200);
    expect(seen[0].url).toBe(AGENT + "/v1/agent/chat");
    const { payload } = await jwtVerify(seen[0].headers.authorization.slice(7), edgePublicKey, { audience: "aomi-api-server" });
    expect(payload.sub).toBe("acct-user");
    expect(payload.resource).toBe(PORTAL + "/v1/agent");
  });

  it("keeps the shared frame's account-wide session index off Build", async () => {
    const response = await call("/v1/agent/sessions?limit=100", "user");
    expect(await response.json()).toEqual({ sessions: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(seen).toHaveLength(0);
  });

  it.each([
    ["/v1/agent/chat/t1/stream", AGENT],
    ["/v1/agent/sessions/t1", AGENT],
    ["/api/account/packages?thread_id=t1", BACKEND],
    ["/api/account/packages/7/icon", BACKEND],
    ["/api/commits/0a1b", BACKEND],
    ["/v1/portfolio", BACKEND],
  ])("serves a chat's %s as the signed-in account", async (path, service) => {
    expect((await call(path, "user")).status).toBe(200);
    expect(seen.map((r) => r.url)).toEqual([service + path]);
  });

  it("only reads the account itself and leaves its settings to Chat", async () => {
    expect((await call("/v1/account", "user", "DELETE")).status).toBe(405);
    expect((await call("/v1/account/agent-wallets", "user", "POST")).status).toBe(405);
    for (const path of ["/v1/account/keys", "/v1/account/pause-all", "/v1/account/merge", "/api/account/workflows"])
      expect((await (await call(path, "user")).json()).tag).toBe("vercel");
    // None of them reached the backend.
    expect(seen.every(({ url }) => url.startsWith("https://portal-vercel.example/"))).toBe(true);
  });

  it("uses account auth for session lookup while leaving other account/control-plane paths alone", async () => {
    expect((await call("/api/auth/get-session")).status).toBe(200);
    expect((await call("/api/auth/siwe/nonce", undefined, "POST")).status).toBe(200);
    expect((await call("/api/auth/siws/nonce", undefined, "POST")).status).toBe(200);
    expect((await call("/api/auth/siwe/nonce", undefined, "POST", "https://untrusted.example")).status).toBe(403);
    expect(seen).toEqual([]);
    expect((await (await call("/v1/account/keys")).json()).tag).toBe("vercel");
  });
});
