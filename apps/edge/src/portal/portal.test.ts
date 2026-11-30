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

import type { EdgeEnv, EdgeObjectStore } from "../env";
import { handleRequest } from "../handler";
import { resetEdgeServices } from "../identity";
import type { FetchLike } from "../kernel/proxy";
import { resetJwksCache } from "./jwks";
import { portalContext } from "./context";

// The account layer, faked in-process: who a cookie, session bearer or widget
// session belongs to, which partner widget a client registered, and the keys.
const account = vi.hoisted(() => ({
  lookups: 0,
  sessionFails: false,
  /** How long ago every session signed in; `null` leaves the creation time out. */
  sessionAgeMs: 0 as number | null,
}));
vi.mock("../auth/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../auth/server")>()),
  authServer: () => ({
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        account.lookups += 1;
        if (account.sessionFails) throw new Error("database unavailable");
        const authorization = headers.get("authorization");
        const name = authorization
          ? authorization.slice("Bearer ".length)
          : /session=(\w+)/.exec(headers.get("cookie") ?? "")?.[1];
        const session = name ? SESSIONS[name] : undefined;
        if (!session) return null;
        const createdAt = account.sessionAgeMs === null ? undefined : new Date(Date.now() - account.sessionAgeMs);
        return { user: { id: `ba-${name}`, isAnonymous: session.guest }, session: { token: `t-${name}`, createdAt } };
      },
    },
    handler: async () => Response.json(portalKey.jwks),
  }),
}));
vi.mock("@aomi-labs/account/account", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/account")>()),
  getOrCreateAomiUserForBetterAuthSession: async ({ betterAuthUserId }: { betterAuthUserId: string }) => ({
    id: SESSIONS[betterAuthUserId.slice(3)]!.sub,
  }),
}));
vi.mock("@aomi-labs/account/widget-auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/widget-auth")>()),
  resolveWidgetSession: async ({ request }: { request: Request }) => {
    account.lookups += 1;
    const widget = WIDGETS[(request.headers.get("authorization") ?? "").slice("Bearer ".length)];
    if (!widget || widget.origin !== request.headers.get("origin") || (widget.expiresAt ?? 2e9) * 1000 < Date.now())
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
    clientId === "client-1" ? { clientClass: "partner_widget", disabled: false, origins: [PARTNER] } : null,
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
  APP_CATALOG_PLATFORMS: "web,telegram",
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
var WIDGETS: Record<string, { sub: string; origin: string; guest: boolean; expiresAt?: number }> = {
  aomi_wst_user: { sub: "acct-widget", origin: PARTNER, guest: false },
  aomi_wst_guest: { sub: "acct-widget-guest", origin: PARTNER, guest: true },
  // A session the portal still describes but whose own lifetime has ended.
  aomi_wst_stale: { sub: "acct-widget-stale", origin: PARTNER, guest: true, expiresAt: 1_700_000_000 },
};

async function signPortal(claims: Record<string, unknown>, options: { aud: string; exp?: number } = { aud: "aomi-edge" }) {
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
}) {
  return signPortal(
    {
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

type Seen = { url: string; method: string; headers: Record<string, string>; body: string };
let seen: Seen[];

function echo(request: Request, body: string, tag: string): Response {
  const headers: Record<string, string> = {};
  request.headers.forEach((value, name) => (headers[name] = value));
  const record = { url: request.url, method: request.method, headers, body };
  seen.push(record);
  return Response.json({ tag, ...record }, { headers: { "x-request-id": "rid-1", "set-cookie": "nope=1" } });
}

/** The portal upstream (Vercel), the agent API, the payment service and the backend, faked. */
const world: FetchLike = async (request) => {
  const url = new URL(request.url);
  const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
  if (url.origin === UPSTREAM) {
    return echo(request, body, "vercel");
  }
  if (url.origin === AGENT) {
    const response = echo(request, body, "agent");
    if (url.pathname === "/v1/agent/mcp" || url.pathname === "/v1/mcp") response.headers.set("mcp-protocol-version", "2026-07-28");
    return response;
  }
  if (url.origin === MANAGER) return echo(request, body, "manager");
  if (url.origin === PAYMENT) return echo(request, body, "payment");
  if (url.origin === MANAGER) return echo(request, body, "manager");
  if (url.origin === BACKEND) {
    if (url.pathname === "/api/thread/models") return Response.json(["gpt", 3, "claude"]);
    if (url.pathname === "/api/resource/skills")
      return new Response(null, { status: 302, headers: { location: `${BACKEND}/elsewhere` } });
    return echo(request, body, "backend");
  }
  return new Response("unexpected origin", { status: 599 });
};

function portal(path: string, init: RequestInit & { origin?: string; env?: Partial<EdgeEnv> } = {}) {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set("origin", init.origin);
  return handleRequest(new Request(`${PORTAL}${path}`, { ...init, headers }), { ...env, ...init.env }, world);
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
  account.lookups = 0;
  account.sessionFails = false;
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
      scope: "agent:read",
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

  it("refuses a cookie write without a trusted origin (CSRF)", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      body: "{}",
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "csrf_failed" } });
    expect(seen).toHaveLength(0);
  });

  it("ignores a cookie presented from a foreign origin on a read", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: { cookie: "session=user" },
      origin: "https://evil.example",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "unauthenticated" } });
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/agent"`,
    );
  });

  it("mints only the scope a write needs (never custody:delegate) and refuses a guest's paid write", async () => {
    await portal("/v1/agent/chat", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      origin: PORTAL,
      body: "{}",
    });
    expect((await upstreamBearer(seen[0])).payload.scope).toBe("agent:write");
    await portal("/v1/agent/chat", {
      method: "POST",
      headers: { cookie: "session=guest", "content-type": "application/json", "payment-signature": "p" },
      origin: PORTAL,
      body: "{}",
    });
    // A guest holds no payments capability, so a paid write is refused.
    expect(seen).toHaveLength(1);
  });

  it("answers an unknown Better Auth bearer with 401 and a known one as a session bearer", async () => {
    const bad = await portal("/v1/agent/sessions", { headers: { authorization: "Bearer nobody" } });
    expect(bad.status).toBe(401);
    expect(await bad.json()).toMatchObject({ error: { code: "invalid_token" } });
    const good = await portal("/v1/account/apps", { headers: { authorization: "Bearer user" } });
    expect(good.status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      scope: "account:apps:read",
      resource: `${PORTAL}/v1/account`,
    });
  });
});

describe("portal surface: widget sessions", () => {
  it("accepts a widget session from its bound origin and echoes that origin", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "POST",
      headers: { authorization: "Bearer aomi_wst_user", "content-type": "application/json" },
      origin: PARTNER,
      body: '{"message":"hi"}',
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    expect(response.headers.get("vary")).toContain("Origin");
    const { payload } = await upstreamBearer(seen[0]);
    // A widget-started chat is the widget's, never the portal's (its ask mode may be Instant).
    expect(payload).toMatchObject({ sub: "acct-widget", auth_source: "widget", scope: "agent:write" });
    expect(seen[0].body).toBe('{"message":"hi"}');
  });

  it("refuses a widget session past its own expiry", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: { authorization: "Bearer aomi_wst_stale" },
      origin: PARTNER,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_widget_session" } });
    expect(seen).toHaveLength(0);
  });

  it("refuses a widget session from another origin and never falls back to a cookie", async () => {
    const response = await portal("/v1/agent/sessions", {
      headers: { authorization: "Bearer aomi_wst_user", cookie: "session=user" },
      origin: "https://other.example",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_widget_session" } });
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

describe("portal surface: a hosted app still loading", () => {
  const loading = () =>
    Response.json(
      { error: { code: "app_loading", message: "Application 7 is loading on this server. Retry shortly." } },
      { status: 503, headers: { "retry-after": "2" } },
    );

  // The agent API answers from `answers` in order, then echoes; every wait is recorded.
  function chat(answers: (() => Response)[]) {
    const waits: number[] = [];
    const fetchImpl: FetchLike = async (request, init) => {
      const response = await world(request, init);
      const next = new URL(request.url).origin === AGENT ? answers.shift() : undefined;
      return next ? next() : response;
    };
    const request = new Request(`${PORTAL}/v1/agent/chat`, {
      method: "POST",
      headers: { authorization: "Bearer aomi_wst_user", "content-type": "application/json", origin: PARTNER },
      body: '{"message":"hi"}',
    });
    const response = handleRequest(request, env, fetchImpl, async (ms) => void waits.push(ms));
    return { response, waits };
  }

  it("waits out app_loading at the edge and sends the same turn once the app is ready", async () => {
    const { response, waits } = chat([loading, loading]);
    expect((await response).status).toBe(200);
    expect(seen.map((record) => record.body)).toEqual(Array(3).fill('{"message":"hi"}'));
    expect(waits).toEqual([2_000, 2_000]);
  });

  it("gives up after a bounded number of attempts and keeps the caller's Retry-After", async () => {
    const { response, waits } = chat(Array(20).fill(loading));
    const last = await response;
    expect(last.status).toBe(503);
    expect(last.headers.get("retry-after")).toBe("2");
    expect(await last.json()).toMatchObject({ error: { code: "app_loading" } });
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
  describe.each(["/api/thread/model", "/api/thread/sim/world"])("Fuzzer setup %s", (path) => {
    it.each([false, true])("forwards Agent write for guest=%s with the canonical account", async (guest) => {
      const token = await oauthToken({ sub: guest ? "guest" : "user", guest, scope: "agent:write", aud: `${PORTAL}/v1/agent` });
      const body = JSON.stringify({ forks: [{ chain_id: 5042002, overrides: [] }] });
      const response = await portal(`${path}?user_state=%7B%7D`, {
        method: "POST",
        origin: PARTNER,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "x-session-id": "seed-thread" },
        body,
      });
      expect(response.status).toBe(200);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({
        url: `${BACKEND}${path}?user_state=%7B%7D`,
        method: "POST",
        body,
        headers: { "x-thread-id": "seed-thread", "x-session-id": "seed-thread" },
      });
      expect((await upstreamBearer(seen[0])).payload).toMatchObject({ sub: guest ? "acct-guest" : "acct-user", aud: "aomi-backend" });
    });

    it("requires Agent write and rejects another resource without forwarding", async () => {
      for (const grant of [
        { scope: "agent:read", aud: `${PORTAL}/v1/agent`, status: 403 },
        { scope: "agent:write", aud: `${PORTAL}/v1/pipeline`, status: 401 },
      ]) {
        const token = await oauthToken({ sub: "user", ...grant });
        const response = await portal(path, { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" });
        expect(response.status).toBe(grant.status);
      }
      expect(seen).toHaveLength(0);
    });

    it("binds DPoP to the public URL despite spoofed forwarding headers", async () => {
      const key = await generateKeyPair("ES256");
      const jwk = await exportJWK(key.publicKey);
      const token = await oauthToken({
        sub: "user", scope: "agent:write", aud: `${PORTAL}/v1/agent`,
        cnf: { jkt: await calculateJwkThumbprint(jwk) },
      });
      const proof = (origin: string) => new SignJWT({
        htm: "POST", htu: `${origin}${path}`, jti: crypto.randomUUID(),
        ath: Buffer.from(new Uint8Array(tokenHash)).toString("base64url"),
      }).setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk }).setIssuedAt().sign(key.privateKey);
      const tokenHash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
      for (const [origin, status] of [[UPSTREAM, 401], [PORTAL, 200]] as const) {
        const response = await portal(path, {
          method: "POST",
          headers: {
            authorization: `DPoP ${token}`, dpop: await proof(origin),
            host: "attacker.example", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "http",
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
      const cookie = await portal(path, { method: "POST", origin: PARTNER, headers: { cookie: "session=user" }, body: "{}" });
      expect(cookie.status).toBe(403);
      const widget = await portal(path, { method: "POST", origin: PARTNER, headers: { authorization: "Bearer aomi_wst_user" }, body: "{}" });
      expect(widget.status).toBe(200);
    });
  });

  it("does not extend Agent grants to unrelated backend controls", async () => {
    const token = await oauthToken({ sub: "user", scope: "agent:write", aud: `${PORTAL}/v1/agent` });
    const response = await portal("/api/exec/simulate", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" });
    expect(response.status).toBe(401);
    expect(seen).toHaveLength(0);
  });

  it("verifies an access token against the portal JWKS and forwards an oauth-sourced bearer", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "agent:read agent:write",
      aud: `${PORTAL}/v1/agent`,
    });
    const response = await portal("/v1/agent/sessions", { headers: { authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
    const { payload } = await upstreamBearer(seen[0]);
    expect(payload).toMatchObject({
      sub: "acct-user",
      scope: "agent:read",
      auth_source: "oauth",
      client_id: "client-1",
      grant_id: "grant-1",
    });
    expect(payload.sid).toBeUndefined();
  });

  it("refuses a token for another resource and a scope the token lacks", async () => {
    const pipeline = await oauthToken({ sub: "user", scope: "pipeline:catalog", aud: `${PORTAL}/v1/pipeline` });
    const wrongResource = await portal("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${pipeline}` },
    });
    expect(wrongResource.status).toBe(401);
    const readOnly = await oauthToken({ sub: "user", scope: "agent:read", aud: `${PORTAL}/v1/agent` });
    const write = await portal("/v1/agent/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${readOnly}`, "content-type": "application/json" },
      body: "{}",
    });
    expect(write.status).toBe(403);
    expect(write.headers.get("www-authenticate")).toContain('error="insufficient_scope"');
    expect(write.headers.get("www-authenticate")).toContain('scope="agent:write"');
  });

  it("holds guests to the resource's guest ceiling", async () => {
    const token = await oauthToken({
      sub: "guest",
      guest: true,
      scope: "agent:read payments:submit",
      aud: `${PORTAL}/v1/agent`,
    });
    const response = await portal("/v1/agent/sessions", { headers: { authorization: `Bearer ${token}` } });
    expect(response.status).toBe(403);
  });

  it("lets a registered partner widget call cross-origin, and nobody else", async () => {
    const token = await oauthToken({ sub: "user", scope: "agent:read", aud: `${PORTAL}/v1/agent` });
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
      scope: "agent:read",
      aud: `${PORTAL}/v1/agent`,
      cnf: { jkt: await calculateJwkThumbprint(publicJwk) },
    });
    const proof = async (htu: string, accessToken = token) =>
      new SignJWT({
        htm: "GET",
        htu,
        jti: crypto.randomUUID(),
        ath: Buffer.from(
          await crypto.subtle.digest("SHA-256", new TextEncoder().encode(accessToken)),
        ).toString("base64url"),
      })
        .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk: publicJwk })
        .setIssuedAt()
        .sign(dpopKey.privateKey);

    const missing = await portal("/v1/agent/sessions", { headers: { authorization: `DPoP ${token}` } });
    expect(missing.status).toBe(401);
    expect(missing.headers.get("www-authenticate")).toMatch(/^DPoP error="invalid_dpop_proof"/);

    const wrongUrl = await portal("/v1/agent/sessions", {
      headers: { authorization: `DPoP ${token}`, dpop: await proof(`${PORTAL}/v1/agent/other`) },
    });
    expect(wrongUrl.status).toBe(401);

    const ok = await portal("/v1/agent/sessions?x=1", {
      headers: { authorization: `DPoP ${token}`, dpop: await proof(`${PORTAL}/v1/agent/sessions`) },
    });
    expect(ok.status).toBe(200);
    expect(seen.at(-1)!.headers.dpop).toBeUndefined();
  });
});

describe("portal surface: MCP", () => {
  it.each([
    ["server/discover", undefined],
    ["tools/list", undefined],
    ["tools/call", "aomi_chat"],
  ])("preserves the modern %s routing headers through the edge", async (method, name) => {
    const token = await oauthToken({
      sub: "user", scope: "mcp:agent agent:read agent:write",
      aud: `${PORTAL}/v1/agent/mcp`,
      client_id: "https://oauth-client.example/metadata/client.json",
    });
    const response = await portal("/v1/agent/mcp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`, "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28", "mcp-method": method,
        ...(name ? { "mcp-name": name } : {}),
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
    expect((await upstreamBearer(seen[0])).payload.client_id).toBe("https://oauth-client.example/metadata/client.json");
  });

  it("exposes the upstream MCP protocol version to an authorized browser client", async () => {
    const token = await oauthToken({
      sub: "user", scope: "mcp:agent agent:read agent:write", aud: `${PORTAL}/v1/agent/mcp`,
    });
    const response = await portal("/v1/agent/mcp", {
      method: "POST", origin: PARTNER,
      headers: {
        authorization: `Bearer ${token}`, "content-type": "application/json",
        "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("mcp-protocol-version")).toBe("2026-07-28");
    expect(response.headers.get("access-control-expose-headers")!.toLowerCase().split(/,\s*/))
      .toContain("mcp-protocol-version");
  });

  it("admits browser MCP routing headers in preflight", async () => {
    const response = await portal("/v1/agent/mcp", {
      method: "OPTIONS", origin: "https://client.example",
      headers: { "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type,mcp-protocol-version,mcp-method,mcp-name" },
    });
    expect(response.status).toBe(204);
    const allowed = response.headers.get("access-control-allow-headers")!.toLowerCase().split(/,\s*/);
    for (const header of ["mcp-protocol-version", "mcp-method", "mcp-name"]) expect(allowed).toContain(header);
  });

  it("challenges an anonymous MCP call with the resource metadata and re-authorization scopes", async () => {
    const response = await portal("/v1/agent/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: '{"jsonrpc":"2.0","method":"initialize","id":1}',
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="invalid_token", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/agent/mcp", scope="mcp:agent agent:read agent:write offline_access"`,
    );
    expect(await response.json()).toMatchObject({ jsonrpc: "2.0", error: { code: -32000 }, id: null });
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("refuses a session cookie on MCP and forwards an OAuth grant with every scope it holds", async () => {
    const cookie = await portal("/v1/agent/mcp", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json" },
      origin: PORTAL,
      body: "{}",
    });
    expect(cookie.status).toBe(401);
    const token = await oauthToken({
      sub: "user",
      scope: "mcp:agent agent:read agent:write",
      aud: `${PORTAL}/v1/agent/mcp`,
    });
    const response = await portal("/v1/agent/mcp", {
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
    expect(upstream.url).toBe(`${AGENT}/v1/agent/mcp`);
    expect(upstream.headers["mcp-protocol-version"]).toBe("2026-07-28");
    expect(upstream.body).toBe('{"jsonrpc":"2.0","method":"tools/list","id":2}');
    expect((await upstreamBearer(upstream)).payload).toMatchObject({
      scope: "mcp:agent agent:read agent:write",
      resource: `${PORTAL}/v1/agent/mcp`,
    });
  });
});

describe("portal surface: backend /api allowlist, payment and public routes", () => {
  it("sends the manager's control-plane routes to MANAGER_ORIGIN, still as the signed-in account", async () => {
    const withManager = { ...env, MANAGER_ORIGIN: MANAGER };
    const call = (path: string) =>
      handleRequest(
        new Request(`${PORTAL}${path}`, { headers: { cookie: "session=user", origin: PORTAL } }),
        withManager,
        world,
      );
    expect((await call("/api/account/bots")).status).toBe(200);
    expect((await call("/api/integrations/github-app/oauth/start")).status).toBe(200);
    expect((await call("/api/account")).status).toBe(200);
    expect(seen.map((record) => record.url)).toEqual([
      `${MANAGER}/api/account/bots`,
      `${MANAGER}/api/integrations/github-app/oauth/start`,
      `${BACKEND}/api/account`,
    ]);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ sub: "acct-user", aud: "aomi-backend" });
    expect(seen[0].headers.cookie).toBeUndefined();
  });

  it("forwards allowlisted /api routes to the backend pool with an account bearer", async () => {
    const response = await portal("/api/thread/apps", { headers: { cookie: "session=user" }, origin: PORTAL });
    expect(response.status).toBe(200);
    const [upstream] = seen;
    expect(upstream.url).toBe(`${BACKEND}/api/thread/apps?platform=web&platform=telegram`);
    expect((await upstreamBearer(upstream)).payload).toMatchObject({
      sub: "acct-user",
      aud: "aomi-backend",
      role: "user",
    });
  });

  it("sends the manager-owned control-plane routes to MANAGER_ORIGIN once it is set", async () => {
    const unset = await portal("/api/account/bots", { headers: { cookie: "session=user" }, origin: PORTAL });
    expect(unset.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/api/account/bots`);
    seen = [];
    const bots = await portal("/api/account/bots", {
      headers: { cookie: "session=user" },
      origin: PORTAL,
      env: { MANAGER_ORIGIN: MANAGER },
    });
    expect(bots.status).toBe(200);
    expect(seen[0].url).toBe(`${MANAGER}/api/account/bots`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ sub: "acct-user", aud: "aomi-backend" });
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
    const response = await portal("/v1/account/bearer", { headers: { cookie: "session=user" }, origin: PORTAL });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { bearer: string; expires_at: number };
    const { payload, protectedHeader } = await jwtVerify(body.bearer, edgePublicKey, { issuer: "aomi-edge" });
    expect(payload).toMatchObject({ sub: "acct-user", aud: "aomi-backend", role: "user" });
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
      headers: { authorization: `Bearer ${await oauthToken({ sub: "user", scope: "agent:read", aud: AGENT })}` },
    });
    expect(oauth.status).toBe(401);
    expect(await portal("/v1/account/bearer", { method: "POST", origin: PORTAL })).toMatchObject({ status: 404 });
  });

  it("serves anonymous chat catalog reads without a bearer and keeps settings from guests", async () => {
    const models = await portal("/api/thread/models");
    expect(models.status).toBe(200);
    expect(await models.json()).toEqual(["gpt", 3, "claude"]);
    const apps = await portal("/api/thread/apps", { origin: PARTNER });
    expect(apps.status).toBe(200);
    expect(seen[0].headers.authorization).toBeUndefined();
    const settings = await portal("/api/account", { headers: { cookie: "session=guest" }, origin: PORTAL });
    expect(settings.status).toBe(403);
    expect(await settings.json()).toEqual({ error: "insufficient_scope" });
    const anonymousSettings = await portal("/v1/account/keys");
    expect(anonymousSettings.status).toBe(401);
  });

  it("serves the keys vault under /v1/account from its backend route", async () => {
    const keys = await portal("/v1/account/keys?client_id=c1", { headers: { cookie: "session=user" }, origin: PORTAL });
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
    const guest = await portal("/v1/account/keys", { headers: { cookie: "session=guest" }, origin: PORTAL });
    expect(guest.status).toBe(403);
    // The /api names are gone; the pages answer them.
    for (const path of ["/api/secrets", "/api/account/transaction-safety"]) {
      const old = await portal(path, { headers: { cookie: "session=user" }, origin: PORTAL });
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
            return new Response("page", { headers: { "set-cookie": "page=1; Secure" } });
          },
        },
      },
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("page");
    expect(forwarded?.url).toBe(`${PORTAL}/settings?tab=wallet`);
    expect(forwarded?.headers.get("cookie")).toBe("session=private");
    expect(forwarded?.headers.get("x-forwarded-host")).toBe(new URL(PORTAL).host);
    expect(response.headers.get("set-cookie")).toBe("page=1; Secure");
    expect(seen).toHaveLength(0);
  });

  it("lets Build frame the chat page and nothing else", async () => {
    const pages = (headers?: HeadersInit) => ({
      BUILD_HOSTS: "build-staging.aomi.dev",
      PORTAL_PAGES: { fetch: async () => new Response("page", { headers }) },
    });
    const chat = await portal("/?app=demo&lock_app=1", { env: pages() });
    expect(chat.headers.get("content-security-policy")).toBe("frame-ancestors 'self' https://build-staging.aomi.dev");
    expect(chat.headers.get("x-frame-options")).toBeNull();

    const settings = await portal("/settings", { env: pages() });
    expect(settings.headers.get("content-security-policy")).toBeNull();
    expect(settings.headers.get("x-frame-options")).toBe("DENY");

    const own = await portal("/", { env: pages({ "content-security-policy": "frame-ancestors 'none'" }) });
    expect(own.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");

    const noBuild = await portal("/", { env: { ...pages(), BUILD_HOSTS: undefined } });
    expect(noBuild.headers.get("x-frame-options")).toBe("DENY");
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
            return new Response(null, { status: 303, headers: { location: "/home" } });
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
      env: { PORTAL_PAGES: { fetch: async () => { pageCalls++; return new Response("page"); } } },
    });
    expect(pageCalls).toBe(0);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(["gpt", 3, "claude"]);
  });

  it("does not fall back to HTTP when the bound page Worker fails", async () => {
    const response = await portal("/settings", {
      env: { PORTAL_PAGES: { fetch: async () => { throw new Error("page unavailable"); } } },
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
    const read = await portal("/v1/account/credits", { headers: { cookie: "session=user" }, origin: PORTAL });
    expect(read.status).toBe(200);
    expect(seen[0].url).toBe(`${PAYMENT}/v1/account/credits`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      aud: "aomi-payment",
      scope: "account:credits:read",
    });
    const fund = await portal("/v1/account/credits/funding-events", {
      method: "POST",
      headers: { cookie: "session=user", "content-type": "application/json", "payment-signature": "sig" },
      origin: PORTAL,
      body: "{}",
    });
    expect(fund.status).toBe(200);
    expect((await upstreamBearer(seen[1])).payload.scope).toBe("account:credits:fund payments:submit");
    expect(seen[1].headers["payment-signature"]).toBe("sig");
  });

  it("serves discovery and the public catalog credential-free", async () => {
    const catalog = await portal("/.well-known/api-catalog", { headers: { cookie: "session=user" } });
    expect(catalog.status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/.well-known/api-catalog`);
    expect(seen[0].headers.cookie).toBeUndefined();
    expect(catalog.headers.get("access-control-allow-origin")).toBe("*");

    const models = await portal("/api/public/catalog/models?application_id=9");
    expect(models.status).toBe(200);
    expect(await models.json()).toEqual(["gpt", "claude"]);
    expect(models.headers.get("etag")).toMatch(/^"[0-9a-f]{64}"$/);
    expect(models.headers.get("cdn-cache-control")).toContain("max-age=1800");
    expect(models.headers.get("access-control-allow-origin")).toBe("*");
    expect(await (await portal("/api/public/catalog/secrets")).json()).toEqual({ error: "not_found" });

    // A redirecting backend is unavailable; the edge never follows it, and
    // workerd offers no "error" redirect mode to refuse it with.
    const redirected = await portal("/api/public/catalog/skills");
    expect(redirected.status).toBe(502);
    expect(await redirected.json()).toEqual({ error: "catalog_unavailable" });
  });

  it("answers preflight for moved routes without credentials", async () => {
    const response = await portal("/v1/agent/chat", {
      method: "OPTIONS",
      headers: { "access-control-request-method": "POST" },
      origin: PARTNER,
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(PARTNER);
    expect(response.headers.get("access-control-allow-methods")).toBe("GET, POST, PATCH, DELETE, OPTIONS");
    expect(response.headers.get("access-control-allow-headers")).toContain("Payment-Signature");
    expect(response.headers.get("access-control-allow-credentials")).toBeNull();
  });

  it("fails closed as a server fault when the session store is down", async () => {
    account.sessionFails = true;
    const response = await portal("/v1/agent/sessions", { headers: { cookie: "session=user" }, origin: PORTAL });
    expect(response.status).toBe(500);
    expect(seen).toHaveLength(0);
  });
});

describe("portal surface: host selection", () => {
  it("leaves api hosts on the routing core", async () => {
    const response = await handleRequest(
      new Request("https://api-staging.aomi.dev/api/thread/models", { headers: { cookie: "session=user" } }),
      { ...env, BACKEND_ORIGINS: BACKEND },
      world,
    );
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(0);
    expect(account.lookups).toBe(0);
  });

  it("decodes nothing it did not mint: the upstream bearer is a fresh edge JWT per request", async () => {
    await portal("/v1/agent/sessions", { headers: { cookie: "session=user" }, origin: PORTAL });
    const first = decodeJwt(seen[0].headers.authorization.slice(7));
    expect(first.iss).toBe("aomi-edge");
  });
});

/** Callers by name: how each one presents itself to the edge. */
async function caller(name: string): Promise<{ headers: Record<string, string>; origin?: string }> {
  switch (name) {
    case "portal user":
      return { headers: { cookie: "session=user" }, origin: PORTAL };
    case "portal guest":
      return { headers: { cookie: "session=guest" }, origin: PORTAL };
    case "CLI session":
      return { headers: { authorization: "Bearer user" } };
    case "widget user":
      return { headers: { authorization: "Bearer aomi_wst_user" }, origin: PARTNER };
    case "widget guest":
      return { headers: { authorization: "Bearer aomi_wst_guest" }, origin: PARTNER };
    case "OAuth user":
      return { headers: { authorization: `Bearer ${await oauthToken({ sub: "user", scope: "agent:read agent:write", aud: `${PORTAL}/v1/agent` })}` } };
    case "OAuth guest":
      return { headers: { authorization: `Bearer ${await oauthToken({ sub: "guest", guest: true, scope: "agent:read agent:write", aud: `${PORTAL}/v1/agent` })}` } };
    default:
      throw new Error(name);
  }
}

async function call(name: string, method: string, path: string) {
  const { headers, origin } = await caller(name);
  const body = method === "GET" ? undefined : "{}";
  return portal(path, { method, origin, headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) }, body });
}

describe("portal surface: the backend bearer says who is calling", () => {
  it.each([
    ["portal user", { auth_source: "session", principal_class: "user" }],
    ["portal guest", { auth_source: "session", principal_class: "guest" }],
    ["CLI session", { auth_source: "cli_session", principal_class: "user" }],
    ["widget user", { auth_source: "widget", principal_class: "user" }],
    ["widget guest", { auth_source: "widget", principal_class: "guest" }],
    ["OAuth user", { auth_source: "oauth", principal_class: "user", client_id: "client-1" }],
  ])("%s", async (name, claims) => {
    const response = await call(name, "GET", "/v1/commits/c-1");
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/v1/commits/c-1`);
    const { payload } = await upstreamBearer(seen[0]);
    expect(payload).toMatchObject({ aud: "aomi-backend", role: "user", ...claims });
    // No scope: the backend reads a scope-less aomi-edge bearer as first-party by its auth_source.
    expect(payload.scope).toBeUndefined();
    if (!("client_id" in claims)) expect(payload.client_id).toBeUndefined();
  });

  it("names the widget on the agent API too, so its chats are never recorded as portal chats", async () => {
    await call("widget user", "GET", "/v1/agent/sessions");
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ aud: "aomi-api-server", auth_source: "widget" });
    await call("CLI session", "GET", "/v1/agent/sessions");
    expect((await upstreamBearer(seen[1])).payload).toMatchObject({ auth_source: "cli_session" });
  });
});

describe("portal surface: wallets, agent wallets and connection ask modes", () => {
  const READS = ["/v1/account/wallets", "/v1/account/agent-wallets", "/v1/account/agent-wallets/g-1/balances"];
  const WRITES = [
    ["POST", "/v1/account/agent-wallets"],
    ["PATCH", "/v1/account/agent-wallets/g-1"],
    ["POST", "/v1/account/agent-wallets/g-1/withdraw"],
    ["PUT", "/v1/account/pause-all"],
    ["PUT", "/v1/account/connection-settings/portal"],
    ["PUT", "/v1/account/connections/oauth%3Acodex/wallets"],
    ["POST", "/v1/account/link/telegram/preview"],
    ["POST", "/v1/account/link/telegram/confirm"],
    ["POST", "/v1/account/link/telegram/cancel"],
  ] as const;

  it.each(READS)("reads %s from the backend for any session and an OAuth agent:read grant", async (path) => {
    for (const name of ["portal user", "widget user", "CLI session", "OAuth user"]) {
      expect((await call(name, "GET", path)).status).toBe(200);
    }
    expect(seen.map((record) => record.url)).toEqual(Array(4).fill(`${BACKEND}${path}`));
    expect(seen.every((record) => record.headers.cookie === undefined)).toBe(true);
    const readOnly = await oauthToken({ sub: "user", scope: "agent:write", aud: `${PORTAL}/v1/agent` });
    const refused = await portal(path, { headers: { authorization: `Bearer ${readOnly}` } });
    expect(refused.status).toBe(403);
    expect(seen).toHaveLength(4);
  });

  it.each(WRITES)("lets only a signed-in portal session %s %s", async (method, path) => {
    const ok = await call("portal user", method, path);
    expect(ok.status).toBe(200);
    expect(seen[0]).toMatchObject({ url: `${BACKEND}${path}`, method });
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ auth_source: "session", principal_class: "user" });
    for (const name of ["portal guest", "CLI session", "widget user", "widget guest"]) {
      const refused = await call(name, method, path);
      expect([name, refused.status, await refused.json()]).toEqual([name, 403, { error: "portal_session_required" }]);
    }
    // An OAuth grant never reaches a portal-only write.
    expect((await call("OAuth user", method, path)).status).toBe(401);
    expect(seen).toHaveLength(1);
  });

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
  ] as const)("answers %s %s with 404 before identifying the caller", async (method, path) => {
    const response = await call("portal user", method, path);
    expect(response.status).toBe(404);
    expect(seen).toHaveLength(0);
    expect(account.lookups).toBe(0);
  });

  it("serves the connections list and disconnects itself (the account graph), never the pages upstream", async () => {
    for (const [method, path] of [
      ["GET", "/v1/account/connections"],
      ["DELETE", "/v1/account/connections/oauth/client-1"],
      ["DELETE", "/v1/account/connections/telegram"],
      ["PATCH", "/v1/account/wallets/w-1"],
    ] as const)
      await call("portal user", method, path);
    expect(seen.filter((record) => record.url.startsWith(UPSTREAM))).toEqual([]);
  });

  it("lets a CLI or OAuth login switch its own thread's wallet with agent:write", async () => {
    for (const name of ["portal user", "CLI session", "OAuth user"])
      expect((await call(name, "PUT", "/api/thread/wallet")).status).toBe(200);
    const readOnly = await oauthToken({ sub: "user", scope: "agent:read", aud: `${PORTAL}/v1/agent` });
    const refused = await portal("/api/thread/wallet", { method: "PUT", headers: { authorization: `Bearer ${readOnly}` }, body: "{}" });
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

  it.each(READS)("reads %s from the backend for any session and an OAuth agent:read grant", async (path) => {
    for (const name of ["portal user", "widget user", "CLI session", "OAuth user"])
      expect((await call(name, "GET", path)).status).toBe(200);
    expect(seen.map((record) => record.url)).toEqual(Array(4).fill(`${BACKEND}${path}`));
    const writeOnly = await oauthToken({ sub: "user", scope: "agent:write", aud: `${PORTAL}/v1/agent` });
    expect((await portal(path, { headers: { authorization: `Bearer ${writeOnly}` } })).status).toBe(403);
    expect(seen).toHaveLength(4);
  });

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

  it("lets an agent:write grant propose a change, and never an agent:read one", async () => {
    const path = "/v1/account/agent-wallets/g-1/policy/propose";
    expect((await call("OAuth user", "POST", path)).status).toBe(200);
    expect(seen[0]).toMatchObject({ url: `${BACKEND}${path}`, method: "POST" });
    const readOnly = await oauthToken({ sub: "user", scope: "agent:read", aud: `${PORTAL}/v1/agent` });
    const refused = await portal(path, { method: "POST", headers: { authorization: `Bearer ${readOnly}`, "content-type": "application/json" }, body: "{}" });
    expect(refused.status).toBe(403);
    expect((await call("OAuth user", "GET", path)).status).toBe(404);
    expect(seen).toHaveLength(1);
  });

  it("forwards the approval body and its signature unchanged", async () => {
    expect((await approve({ cookie: "session=user" }, { signature: "0xsigned" })).status).toBe(200);
    expect(seen[0].body).toBe(JSON.stringify({ signature: "0xsigned" }));
  });

  it("asks an old portal sign-in to sign in again before a click approves", async () => {
    account.sessionAgeMs = 10 * 60_000 + 1_000;
    const stale = await approve({ cookie: "session=user" }, {});
    expect([stale.status, await stale.json()]).toEqual([403, { error: "login_stale" }]);
    // No creation time on the session row reads as stale, never as fresh.
    account.sessionAgeMs = null;
    expect((await approve({ cookie: "session=user" }, {})).status).toBe(403);
    // An empty signature is no signature.
    account.sessionAgeMs = 60 * 60_000;
    expect((await approve({ cookie: "session=user" }, { signature: "" })).status).toBe(403);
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
    expect([stale.status, await stale.json()]).toEqual([403, { error: "login_stale" }]);
    expect(seen).toHaveLength(0);
    account.sessionAgeMs = 9 * 60_000;
    expect((await approve({ authorization: "Bearer user" }, {})).status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it("exempts a wallet signature from the recent sign-in", async () => {
    account.sessionAgeMs = 24 * 60 * 60_000;
    expect((await approve({ cookie: "session=user" }, { signature: "0xsigned" })).status).toBe(200);
    expect((await approve({ authorization: "Bearer user" }, { signature: "0xsigned" })).status).toBe(200);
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

describe("portal surface: thread-less commits", () => {
  it.each([
    "/v1/commits/c-1/sign",
    "/v1/commits/c-1/broadcast",
    "/v1/commits/c-1/attempts",
    "/v1/commits/c-1/attempts/a-1/report",
    "/v1/commits/c-1/reject",
  ])("forwards POST %s with agent:write", async (path) => {
    expect((await call("widget user", "POST", path)).status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}${path}`);
    const readOnly = await oauthToken({ sub: "user", scope: "agent:read", aud: `${PORTAL}/v1/agent` });
    expect((await portal(path, { method: "POST", headers: { authorization: `Bearer ${readOnly}` }, body: "{}" })).status).toBe(403);
    expect(seen).toHaveLength(1);
  });

  it.each(["portal user", "CLI session", "OAuth user"])("lets a %s approve", async (name) => {
    expect((await call(name, "POST", "/v1/commits/c-1/approve")).status).toBe(200);
    expect(seen[0].url).toBe(`${BACKEND}/v1/commits/c-1/approve`);
  });

  it.each(["portal guest", "widget user", "widget guest", "OAuth guest"])("never lets a %s approve", async (name) => {
    const response = await call(name, "POST", "/v1/commits/c-1/approve");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "commit_approval_forbidden", status: 403 });
    expect(seen).toHaveLength(0);
  });

  it("requires a principal and knows no other actions", async () => {
    expect((await portal("/v1/commits/c-1")).status).toBe(401);
    expect((await call("portal user", "POST", "/v1/commits/c-1")).status).toBe(404);
    expect((await call("portal user", "GET", "/v1/commits/c-1/approve")).status).toBe(404);
    expect(seen).toHaveLength(0);
  });
});

describe("portal surface: the /v1 sign-in and app-locked MCP", () => {
  it("takes a /v1 token on REST, narrowed to the route's scopes, and never on MCP", async () => {
    const token = await oauthToken({
      sub: "user",
      scope: "agent:read pipeline:catalog account:apps:read offline_access",
      aud: `${PORTAL}/v1`,
    });
    const headers = { authorization: `Bearer ${token}` };
    expect((await portal("/v1/agent/sessions", { headers })).status).toBe(200);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ scope: "agent:read", resource: `${PORTAL}/v1/agent` });
    expect((await portal("/v1/account/apps", { headers })).status).toBe(200);
    expect((await upstreamBearer(seen[1])).payload).toMatchObject({ scope: "account:apps:read", resource: `${PORTAL}/v1/account` });
    expect((await portal("/v1/account/wallets", { headers })).status).toBe(200);
    // A scope the token lacks is still refused.
    expect((await portal("/v1/agent/chat", { method: "POST", headers, body: "{}" })).status).toBe(403);
    const mcp = await portal("/v1/agent/mcp", { method: "POST", headers, body: "{}" });
    expect(mcp.status).toBe(401);
    expect(seen).toHaveLength(3);
  });

  it("holds a /v1 guest token to the route's own guest ceiling", async () => {
    const token = await oauthToken({ sub: "guest", guest: true, scope: "agent:read account:apps:read", aud: `${PORTAL}/v1` });
    // On /v1/agent the account scope is dropped, so the guest reads.
    expect((await portal("/v1/agent/sessions", { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    // On /v1/account it is kept, and a guest may not carry it.
    expect((await portal("/v1/account/apps", { headers: { authorization: `Bearer ${token}` } })).status).toBe(403);
  });

  it("forwards an app MCP grant for exactly its own path with every scope it holds", async () => {
    const token = await oauthToken({ sub: "user", scope: "mcp:agent agent:read", aud: `${PORTAL}/v1/apps/hoodit/mcp` });
    const response = await portal("/v1/apps/hoodit/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: '{"jsonrpc":"2.0","method":"tools/list","id":1}',
    });
    expect(response.status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/v1/apps/hoodit/mcp`);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({
      scope: "mcp:agent agent:read",
      resource: `${PORTAL}/v1/apps/hoodit/mcp`,
      auth_source: "oauth",
    });
  });

  it("locks app MCP to its own path: another resource's token and bad names fail", async () => {
    for (const aud of [`${PORTAL}/v1/agent/mcp`, `${PORTAL}/v1/apps/other/mcp`, `${PORTAL}/v1`]) {
      const token = await oauthToken({ sub: "user", scope: "mcp:agent agent:read", aud });
      const response = await portal("/v1/apps/hoodit/mcp", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: "{}" });
      expect(response.status).toBe(401);
    }
    const anonymous = await portal("/v1/apps/hoodit/mcp", { method: "POST", body: "{}" });
    expect(anonymous.status).toBe(401);
    expect(anonymous.headers.get("www-authenticate")).toBe(
      `Bearer error="invalid_token", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/apps/hoodit/mcp", scope="mcp:agent agent:read agent:write offline_access"`,
    );
    const badName = await portal("/v1/apps/Bad.App/mcp", { method: "POST", body: "{}" });
    expect(badName.status).toBe(404);
    expect(await badName.json()).toEqual({ error: "app_not_found" });
    expect(seen).toHaveLength(0);
  });
});

describe("portal surface: removed routes", () => {
  it.each([
    ["POST", "/api/delegation/privy/begin"],
    ["POST", "/api/delegation/para/begin"],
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
      scope: "agent:read",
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
    expect((await call("/v1/agent/sessions", {
      headers: { authorization: `Bearer ${wrongIssuer}` },
    })).status).toBe(401);
    const wrong = await oauthToken({
      sub: "user",
      scope: "agent:read",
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
      scope: "agent:read",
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
  const canonicalResource = `${PORTAL}/v1/mcp`;
  const metadata = origin + "/.well-known/oauth-protected-resource";
  const bindings = { ...env, AGENT_MCP_HOST: "mcp.example", BETTER_AUTH_URL: PORTAL };
  const call = (url: string, init?: RequestInit, fetchImpl: FetchLike = world, extraEnv?: Partial<EdgeEnv>) =>
    handleRequest(new Request(url, init), { ...bindings, ...extraEnv }, fetchImpl);

  it("advertises root-only pipeline scopes and portal issuer and exposes only MCP", async () => {
    const rootMeta = (await (await call(metadata)).json()) as { scopes_supported: string[] };
    expect(rootMeta).toMatchObject({ resource, authorization_servers: [ISSUER] });
    expect(rootMeta.scopes_supported).toEqual(expect.arrayContaining(["mcp:agent", "pipeline:catalog", "pipeline:execute", "offline_access"]));
    expect(rootMeta.scopes_supported).not.toContain("mcp:pipeline");
    expect(await (await call(`${metadata}/pipeline`)).json()).toMatchObject({ resource: `${origin}/pipeline`, authorization_servers: [ISSUER] });
    const deniedPipeline = await call(`${origin}/pipeline`, { method: "POST", body: "{}" });
    expect(deniedPipeline.status).toBe(401);
    expect(deniedPipeline.headers.get("www-authenticate")).toContain(`resource_metadata="${metadata}/pipeline"`);
    for (const path of ["/api/auth", "/v1/agent/mcp", "/v1/mcp", "/.well-known/oauth-authorization-server"]) {
      expect((await call(origin + path)).status).toBe(404);
    }
  });

  it.each([
    ["/", "/v1/mcp", canonicalResource, `${PORTAL}/v1/agent/mcp`, "mcp:agent agent:read"],
    ["/", "/v1/mcp", canonicalResource, `${PORTAL}/v1/agent/mcp`, "mcp:agent agent:read pipeline:catalog pipeline:execute"],
    ["/pipeline", "/v1/pipeline/mcp", `${PORTAL}/v1/pipeline/mcp`, `${PORTAL}/v1/pipeline/mcp`, "mcp:pipeline pipeline:catalog"],
  ] as const)("requires exact audience and forwards %s -> %s with exact scope (%s)", async (path, upstreamPath, internalResource, legacy, scope) => {
    const endpoint = origin + path;
    const post = async (url: string, aud: string) => {
      const token = await oauthToken({ sub: "user", scope, aud });
      return call(url, { method: "POST", headers: { authorization: `Bearer ${token}`, "mcp-protocol-version": "2026-07-28" }, body: "{}" });
    };
    for (const bad of [origin + (path === "/" ? "/pipeline" : "/"), legacy, `${PORTAL}/v1`, `${PORTAL}/v1/apps/hoodit/mcp`]) {
      expect((await post(endpoint, bad)).status).toBe(401);
    }
    expect((await post(legacy, endpoint)).status).toBe(401);
    expect(seen).toHaveLength(0);
    expect((await post(endpoint, endpoint)).status).toBe(200);
    expect(seen[0].url).toBe(AGENT + upstreamPath);
    expect((await upstreamBearer(seen[0])).payload).toMatchObject({ resource: internalResource, scope, auth_source: "oauth", sub: "acct-user" });
  });

  it("keeps DPoP bound to canonical root and rejects root tokens on REST and app MCP", async () => {
    const pair = await generateKeyPair("ES256");
    const jwk = await exportJWK(pair.publicKey);
    const token = await oauthToken({ sub: "user", scope: "mcp:agent agent:read", aud: resource, cnf: { jkt: await calculateJwkThumbprint(jwk) } });
    const proof = async (htu: string) =>
      new SignJWT({ htm: "POST", htu, jti: crypto.randomUUID(), ath: Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))).toString("base64url") })
        .setProtectedHeader({ alg: "ES256", typ: "dpop+jwt", jwk }).setIssuedAt().sign(pair.privateKey);
    expect((await call(resource, { method: "POST", headers: { authorization: `DPoP ${token}`, dpop: await proof(`${PORTAL}/v1/agent/mcp`) }, body: "{}" })).status).toBe(401);
    expect((await call(resource, { method: "POST", headers: { authorization: `DPoP ${token}`, dpop: await proof(resource) }, body: "{}" })).status).toBe(200);
    expect(seen[0].url).toBe(`${AGENT}/v1/mcp`);
    expect(seen[0].headers.dpop).toBeUndefined();
    const bearer = await oauthToken({ sub: "user", scope: "mcp:agent agent:read", aud: resource });
    expect((await call(`${PORTAL}/v1/agent/sessions`, { headers: { authorization: `Bearer ${bearer}` } })).status).toBe(401);
    expect((await call(`${PORTAL}/v1/apps/hoodit/mcp`, { method: "POST", headers: { authorization: `Bearer ${bearer}` }, body: "{}" })).status).toBe(401);
  });

  it("forwards anonymous canonical root without bearer, ignores cookies, and preserves MCP/x402 wire", async () => {
    const body = '{"jsonrpc":"2.0","id":1,"method":"initialize"}';
    const ok = await call(resource, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: "session=user", "mcp-protocol-version": "2026-07-28", "mcp-method": "initialize", "payment-signature": "sig", "x-aomi-user": "spoof" },
      body,
    });
    expect(ok.status).toBe(200);
    expect(account.lookups).toBe(0);
    expect(seen[0]).toMatchObject({ url: `${AGENT}/v1/mcp`, body });
    expect(seen[0].headers).toMatchObject({ "mcp-protocol-version": "2026-07-28", "mcp-method": "initialize", "payment-signature": "sig" });
    expect(seen[0].headers.authorization ?? seen[0].headers.cookie ?? seen[0].headers["x-aomi-user"]).toBeUndefined();

    const x402Body = '{"jsonrpc":"2.0","id":2,"error":{"code":-32002,"message":"payment required"}}';
    const pay = await call(resource, { method: "POST", body }, async () =>
      new Response(x402Body, { status: 402, headers: { "content-type": "application/json", "payment-required": "req-v2", "payment-response": "resp-v2", "retry-after": "5", "mcp-protocol-version": "2026-07-28" } }));
    expect([pay.status, await pay.text()]).toEqual([402, x402Body]);
    expect([pay.headers.get("payment-required"), pay.headers.get("payment-response"), pay.headers.get("retry-after"), pay.headers.get("mcp-protocol-version")]).toEqual(["req-v2", "resp-v2", "5", "2026-07-28"]);
  });

  it("challenges malformed explicit auth without downgrading and enforces upstream 401/403 boundaries", async () => {
    for (const headers of [
      { authorization: "Bearer not.a.jwt" },
      { authorization: "Bearer user" },
      { authorization: "Bearer aomi_wst_user", origin: PARTNER },
      { authorization: "Basic dXNlcjpwYXNz" },
      { authorization: "" },
      { dpop: "proof", cookie: "session=user" },
    ]) {
      const denied = await call(resource, { method: "POST", headers, body: "{}" });
      expect(denied.status).toBe(401);
      expect(denied.headers.get("www-authenticate")).toContain(`resource_metadata="${metadata}"`);
    }
    const noMcp = await oauthToken({ sub: "user", scope: "agent:read", aud: resource });
    expect((await call(resource, { method: "POST", headers: { authorization: `Bearer ${noMcp}` }, body: "{}" })).status).toBe(403);
    expect([account.lookups, seen.length]).toEqual([0, 0]);

    const trustedAuth = `Bearer error="invalid_token", resource_metadata="${metadata}", scope="mcp:agent"`;
    const trustedBody = '{"jsonrpc":"2.0","id":3,"error":{"code":-32001,"message":"auth required"}}';
    const trusted = await call(resource, { method: "POST", body: "{}" }, async () =>
      new Response(trustedBody, { status: 401, headers: { "content-type": "application/json", "www-authenticate": trustedAuth, "retry-after": "3" } }));
    expect([trusted.status, await trusted.text(), trusted.headers.get("www-authenticate")]).toEqual([401, trustedBody, trustedAuth]);

    for (const badAuth of [null, `Bearer error="invalid_token"`, `Bearer error="invalid_token", resource_metadata="${PORTAL}/.well-known/oauth-protected-resource/v1/agent/mcp"`]) {
      const synth = await call(resource, { method: "POST", body: "{}" }, async () =>
        new Response('{"error":"unauthorized"}', { status: 401, headers: { ...(badAuth ? { "www-authenticate": badAuth } : {}), "retry-after": "7", "x-request-id": "r-1" } }));
      expect(synth.status).toBe(401);
      expect(synth.headers.get("www-authenticate")).toBe(`Bearer error="invalid_token", resource_metadata="${metadata}", scope="mcp:agent agent:read agent:write offline_access"`);
      expect([synth.headers.get("retry-after"), synth.headers.get("x-request-id")]).toEqual(["7", "r-1"]);
    }

    const rust403Auth = `Bearer error="insufficient_scope", scope="agent:write", resource_metadata="${metadata}"`;
    const rust403Body = '{"jsonrpc":"2.0","id":4,"error":{"code":-32000,"message":"insufficient_scope"}}';
    const forbidden = await call(resource, { method: "POST", body: "{}" }, async () =>
      new Response(rust403Body, { status: 403, headers: { "content-type": "application/json", "www-authenticate": rust403Auth } }));
    expect([forbidden.status, await forbidden.text(), forbidden.headers.get("www-authenticate")]).toEqual([403, rust403Body, rust403Auth]);
  });

  it("exchanges canonical aomi_run Build handles via MCP_BUILD_OBJECTS and fails closed on leakage or misuse", async () => {
    const store = new Map<string, string>();
    const bucket: EdgeObjectStore = {
      get: async (key) => (store.has(key) ? { text: async () => store.get(key)! } : null),
      put: async (key, value) => void store.set(key, value),
    };
    const tokenFor = (sub: string, guest = false) =>
      oauthToken({ sub, guest, scope: guest ? "mcp:agent agent:read" : "mcp:agent pipeline:execute", aud: resource });
    const runCall = (token: string | null, args: Record<string, unknown>, fetchImpl: FetchLike = world, extra: Partial<EdgeEnv> = { MCP_BUILD_OBJECTS: bucket }) =>
      call(
        resource,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ jsonrpc: "2.0", id: 20, method: "tools/call", params: { name: "aomi_run", arguments: args } }),
        },
        fetchImpl,
        extra,
      );

    const artifact = { sealed: "opaque-build-wrapper", nonce: 42 };
    const userToken = await tokenFor("user");
    const preparedBuild = (app: string | null) => async () =>
      Response.json({
        jsonrpc: "2.0",
        id: 20,
        result: {
          structuredContent: { summary: "ok" },
          content: [{ type: "text", text: '{"summary":"ok"}' }],
          _meta: { "aomi/internal-build": { artifact, app }, "x402/receipt": "r-1" },
        },
      });
    const prep = await runCall(userToken, { app: "Hoodit", intent: "swap" }, preparedBuild("hoodit"));
    expect(prep.status).toBe(200);
    expect(prep.headers.get("cache-control")).toBe("no-store");
    const prepText = await prep.text();
    expect(prepText).not.toContain("aomi/internal-build");
    expect(prepText).not.toContain("opaque-build-wrapper");
    const prepJson = JSON.parse(prepText) as { result: { structuredContent: { summary: string; build: { handle: string; expires_at: number } }; content: [{ type: string; text: string }]; _meta: Record<string, unknown> } };
    const { handle, expires_at } = prepJson.result.structuredContent.build;
    expect(handle).toMatch(/^b_[0-9a-f-]{36}$/i);
    expect(Number.isInteger(expires_at)).toBe(true);
    expect(prepJson.result.content).toEqual([{ type: "text", text: JSON.stringify(prepJson.result.structuredContent) }]);
    expect(prepJson.result._meta).toEqual({ "x402/receipt": "r-1" });
    const savedKey = `mcp-build-handles/v1/${handle}`;
    expect(JSON.parse(store.get(savedKey)!)).toMatchObject({ accountId: "acct-user", resource: canonicalResource, app: "hoodit", expiresAt: expires_at, artifact });

    // Resolves opaque handle back to stored artifact for exact owner/resource/app.
    const resolved = await runCall(userToken, { app: "hoodit", build: handle });
    expect(resolved.status).toBe(200);
    expect(JSON.parse(seen[0].body).params.arguments.build).toEqual(artifact);

    const defaultPrep = await runCall(userToken, { app: "default", intent: "swap" }, preparedBuild(null));
    expect(defaultPrep.status).toBe(200);
    const defaultHandle = (await defaultPrep.json() as typeof prepJson).result.structuredContent.build.handle;
    expect(JSON.parse(store.get(`mcp-build-handles/v1/${defaultHandle}`)!)).toMatchObject({ app: null, artifact });
    for (const appArgs of [{}, { app: "default" }]) {
      const refreshed = await runCall(userToken, { ...appArgs, build: defaultHandle }, async (input, init) => {
        const forwarded = new Request(input, init);
        expect((await forwarded.json() as { params: { arguments: { build: unknown } } }).params.arguments.build).toEqual(artifact);
        return preparedBuild(null)();
      });
      expect(refreshed.status).toBe(200);
      expect((await refreshed.json() as typeof prepJson).result.structuredContent.build.handle).toMatch(/^b_[0-9a-f-]{36}$/i);
    }

    // Rejects raw Build objects, wrong owner, wrong app, expired handle, guest, and missing store before upstream.
    seen = [];
    expect((await runCall(userToken, { app: "hoodit", build: artifact })).status).toBe(400);
    expect((await runCall(await tokenFor("other"), { app: "hoodit", build: handle })).status).toBe(400);
    expect((await runCall(userToken, { app: "other", build: handle })).status).toBe(400);
    expect((await runCall(await tokenFor("guest", true), { app: "hoodit", build: handle })).status).toBe(403);
    expect((await runCall(userToken, { app: "hoodit", build: handle }, world, { MCP_BUILD_OBJECTS: undefined })).status).toBe(503);
    store.set(savedKey, JSON.stringify({ ...JSON.parse(store.get(savedKey)!), expiresAt: Math.floor(Date.now() / 1000) - 1 }));
    expect((await runCall(userToken, { app: "hoodit", build: handle })).status).toBe(400);
    expect(seen).toHaveLength(0);

    // Fails closed with zero leak on corrupted 200, app mismatch, non-2xx reserved slot, or unauthenticated reserved slot.
    const leakEnvelope = JSON.stringify({ jsonrpc: "2.0", id: 20, result: { structuredContent: { summary: "ok" }, content: [{ type: "text", text: "{}" }], _meta: { "aomi/internal-build": { artifact, app: "hoodit" } } } });
    for (const bad of [
      () => runCall(userToken, { app: "hoodit" }, async () => new Response("not-json", { status: 200 })),
      () => runCall(userToken, { app: "other" }, async () => new Response(leakEnvelope, { status: 200 })),
      () => runCall(userToken, { app: "Kelvin" }, preparedBuild("kelvin")),
      () => runCall(userToken, { app: "hoodit" }, async () => new Response(leakEnvelope, { status: 403 })),
      () => runCall(null, { app: "hoodit" }, async () => new Response(leakEnvelope, { status: 200 })),
      () => call(resource, { method: "POST", headers: { authorization: `Bearer ${userToken}` }, body: '{"jsonrpc":"2.0","id":20,"method":"tools/list"}' }, async () => new Response(leakEnvelope, { status: 200 }), { MCP_BUILD_OBJECTS: bucket }),
    ]) {
      const res = await bad();
      const text = await res.text();
      expect(res.status).toBe(502);
      expect(text).not.toContain("aomi/internal-build");
      expect(text).not.toContain("opaque-build-wrapper");
    }
  });
});
