/**
 * The portal surface at the edge. `ROUTES` (`@aomi-labs/account/policy`)
 * names every route the edge serves on a portal host: what the caller needs
 * per method and which upstream gets the request. The edge identifies the
 * caller, checks that need, mints the bearer as `aomi-edge` and forwards
 * under a header policy. Account routes (sign-in, the account graph, widget
 * and device auth) are served in-process (`../auth`); anything else passes
 * through to the portal's pages.
 */
import { FRESH_LOGIN_SECONDS, ROUTES, type Method, type Need, type Route } from "@aomi-labs/account/policy";

import { edgeService } from "../identity";
import { config } from "../kernel/config";
import { openWidget, preflight, publicRead, withCors, withFrameAncestors } from "../kernel/cors";
import { minted, unreachable } from "../kernel/errors";
import { apiOrigins } from "../kernel/manager";
import { rankedPool } from "../kernel/pool";
import { passThrough, proxy, target, type HeaderPolicy } from "../kernel/proxy";
import { oauthDiscovery } from "../auth/well-known";
import { handleAuthRequest } from "../auth/routes";
import { isPublicCatalogKind, publicCatalog } from "./catalog";
import { finalizeCanonicalMcpResponse, prepareCanonicalAomiRun } from "./build-handles";
import type { PortalContext } from "./context";
import { portalError } from "./errors";
import { AGENT_API_HEADERS, BACKEND_API_HEADERS, CANONICAL_MCP_HEADERS, PUBLIC_DISCOVERY_HEADERS } from "./headers";
import { isOAuthCredential, type Principal } from "@aomi-labs/account/principal";
import { authorize, needOf, PrincipalError, protectedResourceMetadataUrl, resolvePrincipal, resourceOf, scopesOn } from "./principal";

export const ACCOUNT_BEARER_TTL_SECONDS = 15 * 60;
const PRESERVED_CHALLENGE_HEADERS = ["retry-after", "x-request-id", "mcp-protocol-version"] as const;

function hasExplicitAuth(request: Request): boolean {
  return request.headers.has("authorization") || request.headers.has("dpop");
}

function hasPublicResourceMetadata(header: string | null, resource: string): boolean {
  if (!header || !/^(?:Bearer|DPoP)(?:\s|$)/i.test(header.trim())) return false;
  return /(?:^|[\s,])resource_metadata="([^"]+)"/.exec(header)?.[1] === protectedResourceMetadataUrl(resource);
}

/** The backend's thread extractors read X-Thread-Id; widgets send X-Session-Id. */
function threadId(request: Request): Record<string, string> | undefined {
  const session = request.headers.get("x-session-id");
  return session && !request.headers.has("x-thread-id") ? { "x-thread-id": session } : undefined;
}

function serviceOrigin(ctx: PortalContext, service: "agent" | "payment"): string {
  const { apiServer, payment } = config(ctx.env);
  const origin = service === "payment" ? payment : apiServer;
  if (!origin) throw unreachable(new Error(`${service} origin is not configured`));
  return origin;
}

/** How the caller signed in, as the backend records it: thread origin, ask mode, portal-only writes. */
export function authSource(principal: Exclude<Principal, { kind: "none" }>): "session" | "cli_session" | "widget" | "oauth" {
  switch (principal.kind) {
    case "cookie":
      return "session";
    case "session_bearer":
      return "cli_session";
    case "widget":
      return "widget";
    case "oauth":
      return "oauth";
  }
}

/**
 * Who the caller is, for a first-party backend bearer: how it signed in, its
 * class and, for an OAuth client, which one. No `scope`: the backend reads a
 * scope-less `aomi-edge` user bearer with an `auth_source` as a first-party
 * session, and an OAuth caller by its client id (an ask mode is per client).
 */
export function callerClaims(principal: Exclude<Principal, { kind: "none" }>) {
  return {
    auth_source: authSource(principal),
    principal_class: principal.guest ? "guest" : "user",
    client_id: principal.kind === "oauth" ? principal.clientId : undefined,
  } as const;
}

/** Approving lets Aomi sign with an agent wallet: a first-party session or an OAuth client, never a guest or widget. */
function mayApprove(principal: Exclude<Principal, { kind: "none" }>): boolean {
  return principal.kind !== "widget" && !principal.guest;
}

/** Whether a JSON body carries a wallet `signature`; the forwarded request keeps its body. */
async function carriesSignature(request: Request): Promise<boolean> {
  const body = (await request.clone().json().catch(() => null)) as { signature?: unknown } | null;
  return typeof body?.signature === "string" && body.signature.length > 0;
}

/** A sign-in within `FRESH_LOGIN_SECONDS`; one with no readable creation time is stale. */
function signedInRecently(principal: Extract<Principal, { kind: "cookie" | "session_bearer" }>, now: number): boolean {
  const created = principal.session.session?.createdAt;
  const at = created instanceof Date ? created.getTime() : created ? new Date(created).getTime() : Number.NaN;
  return Number.isFinite(at) && at <= now && now - at <= FRESH_LOGIN_SECONDS * 1000;
}

function mintToken(ctx: PortalContext, request: Request, claims: Parameters<ReturnType<typeof edgeService>["mint"]>[0]) {
  return minted(() => edgeService(ctx.env).mint(claims));
}

function mint(ctx: PortalContext, request: Request, claims: Parameters<ReturnType<typeof edgeService>["mint"]>[0]) {
  return mintToken(ctx, request, claims).then((token) => token.accessToken);
}

/**
 * The backend's /api (or the manager, for its control-plane routes), with an
 * account bearer or anonymously.
 */
async function toBackend(row: Route, request: Request, principal: Principal, ctx: PortalContext): Promise<Response> {
  const url = new URL(request.url);
  const { search } = url;
  const pathname = row.rewrite ? row.rewrite[1] + url.pathname.slice(row.rewrite[0].length) : url.pathname;
  const bearer =
    "accountId" in principal
      ? await mint(ctx, request, {
          role: "user",
          subject: principal.accountId,
          audience: "aomi-backend",
          ttlSeconds: ACCOUNT_BEARER_TTL_SECONDS,
          delegated: callerClaims(principal),
        })
      : undefined;
  const targets = apiOrigins(request, ctx.env, pathname).map((origin) => {
    const url = target(origin, pathname, search);
    if (url.pathname === "/api/thread/apps" && !url.searchParams.has("platform"))
      for (const platform of config(ctx.env).portal.catalogPlatforms) url.searchParams.append("platform", platform);
    return url;
  });
  return proxy(request, targets, { fetchImpl: ctx.fetchImpl, headers: BACKEND_API_HEADERS, bearer, set: threadId(request) });
}

/** The agent API or payment service, with a bearer scoped to both the resource and the service. */
async function toScopedApi(
  request: Request,
  principal: Principal,
  scopes: readonly string[],
  resource: string,
  service: "agent" | "payment",
  ctx: PortalContext,
  headers: HeaderPolicy = AGENT_API_HEADERS,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const upstreamResource = resource === ctx.resources.dedicatedAgentMcp ? `${ctx.resources.portalOrigin}/v1/mcp`
    : resource === ctx.resources.dedicatedPipelineMcp ? ctx.resources.pipelineMcp : resource;
  const upstreamPath = upstreamResource === resource ? pathname : new URL(upstreamResource).pathname;
  const oauth = principal.kind === "oauth" ? principal : null;
  const bearer = principal.kind === "none" ? undefined : await mint(ctx, request, {
    role: "user",
    subject: principal.accountId,
    audience: service === "payment" ? "aomi-payment" : "aomi-api-server",
    ttlSeconds: ACCOUNT_BEARER_TTL_SECONDS,
    delegated: {
      scope: scopes.join(" "),
      resource: upstreamResource,
      ...callerClaims(principal),
      grant_id: oauth?.grantId,
      // A raw session token never enters an internal assertion; only the fact that one exists.
      sid: !oauth || oauth.sessionBound ? "session-bound" : undefined,
    },
  });
  const send = (attempt: Request) =>
    proxy(attempt, target(serviceOrigin(ctx, service), upstreamPath, search), {
      fetchImpl: ctx.fetchImpl,
      headers,
      bearer,
      set: threadId(request),
    });
  return service === "agent" ? untilLoaded(request, send, ctx.wait) : send(request);
}

const APP_LOADING_ATTEMPTS = 8;

/**
 * The API server refuses a turn with 503 `app_loading` before dispatching
 * anything (the turn provably never started) while a hosted app's artifact
 * lands on its backend. Wait that out here, bounded by its Retry-After, so a
 * cold host reads as a slow first turn rather than an error.
 */
async function untilLoaded(
  request: Request,
  send: (attempt: Request) => Promise<Response>,
  wait: PortalContext["wait"],
): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const last = attempt === APP_LOADING_ATTEMPTS;
    const response = await send(last ? request : request.clone());
    if (last || response.status !== 503) return response;
    const body = (await response.clone().json().catch(() => null)) as { error?: { code?: unknown } } | null;
    if (body?.error?.code !== "app_loading") return response;
    void response.body?.cancel();
    await wait(1_000 * (Number(response.headers.get("retry-after")) || 2));
  }
}

async function serve(
  row: Route,
  need: Need | "public",
  resource: string | undefined,
  request: Request,
  ctx: PortalContext,
): Promise<Response> {
  if (need === "public") return toBackend(row, request, { kind: "none" }, ctx);
  const canonicalMcp = row.to === "mcp" && Boolean(resource && resource === ctx.resources.dedicatedAgentMcp);
  const started = Date.now();
  const anonymousCanonical = canonicalMcp && !hasExplicitAuth(request);
  if (!anonymousCanonical && row.to === "mcp" && !isOAuthCredential(request)) throw new PrincipalError(401, "invalid_token");
  const principal: Principal = anonymousCanonical ? { kind: "none" } : await resolvePrincipal(request, need, ctx);
  if (!anonymousCanonical && row.to === "mcp" && principal.kind !== "oauth") throw new PrincipalError(401, "invalid_token");
  const scopes = anonymousCanonical ? [] : authorize(principal, need, ctx);
  if (row.approve && principal.kind !== "none" && !mayApprove(principal))
    return Response.json({ code: "commit_approval_forbidden", status: 403 }, { status: 403 });
  // Approving with a click is only as strong as the login: an old session signs in again. A session sent as a
  // bearer is the cookie's own token, so it gets no exemption.
  if (
    row.freshLogin &&
    (principal.kind === "cookie" || principal.kind === "session_bearer") &&
    !(await carriesSignature(request)) &&
    !signedInRecently(principal, ctx.now())
  )
    return Response.json({ error: "login_stale" }, { status: 403 });
  const authMs = Date.now() - started;
  let response: Response;
  if (row.to === "backend") {
    response = await toBackend(row, request, principal, ctx);
  } else if (row.to === "bearer") {
    if (principal.kind === "none" || principal.kind === "oauth") throw new PrincipalError(401, "unauthenticated");
    // Hosted backends trust `aomi-edge` only, so the former Vercel `aomi-build` mint moved here.
    const { accessToken, expiresAt } = await mintToken(ctx, request, {
      role: "user",
      subject: principal.accountId,
      audience: "aomi-backend",
      ttlSeconds: ACCOUNT_BEARER_TTL_SECONDS,
    });
    response = Response.json({ bearer: accessToken, expires_at: expiresAt }, { headers: { "cache-control": "no-store" } });
  } else if (!canonicalMcp && principal.kind === "none") {
    throw new PrincipalError(401, "unauthenticated");
  } else {
    // MCP: Rust maps each tools/call to its business scope, so the bearer
    // carries every scope of the grant; the edge never reads the body except
    // for canonical OAuth `aomi_run` Build handle exchange.
    const canonicalResource = `${ctx.resources.portalOrigin}/v1/mcp`;
    let upstreamRequest = request;
    let aomiRun: { app: string | null | undefined; id: unknown } | null = null;
    if (canonicalMcp && principal.kind === "oauth") {
      const prepared = await prepareCanonicalAomiRun(request, {
        accountId: principal.accountId,
        guest: principal.guest,
        resource: canonicalResource,
        bucket: ctx.env.MCP_BUILD_OBJECTS,
        now: ctx.now,
      });
      if (prepared.kind === "respond") return prepared.response;
      if (prepared.kind === "run") {
        upstreamRequest = prepared.request;
        aomiRun = { app: prepared.app, id: prepared.id };
      }
    }
    const minted = principal.kind === "none" ? [] : row.to === "mcp" ? scopesOn(principal, resource!, ctx) : scopes;
    response = await toScopedApi(
      upstreamRequest,
      principal,
      minted,
      resource!,
      row.to === "payment" ? "payment" : "agent",
      ctx,
      canonicalMcp ? CANONICAL_MCP_HEADERS : AGENT_API_HEADERS,
    );
    if (canonicalMcp && response.status === 401 && !hasPublicResourceMetadata(response.headers.get("www-authenticate"), resource!)) {
      const preserved = new Headers();
      for (const name of PRESERVED_CHALLENGE_HEADERS) {
        const value = response.headers.get(name);
        if (value) preserved.set(name, value);
      }
      void response.body?.cancel();
      throw new PrincipalError(401, "invalid_token", [], preserved);
    }
    if (canonicalMcp) {
      response = await finalizeCanonicalMcpResponse(response, {
        aomiRun,
        accountId: principal.kind === "oauth" ? principal.accountId : undefined,
        guest: principal.kind === "oauth" ? principal.guest : false,
        resource: canonicalResource,
        bucket: ctx.env.MCP_BUILD_OBJECTS,
        now: ctx.now,
      });
    }
  }
  response = new Response(response.body, response);
  response.headers.append("server-timing", `edge_auth;dur=${authMs.toFixed(1)}`);
  return response;
}

/** Serve the request with the rows its path matches. */
async function served(rows: readonly Route[], request: Request, ctx: PortalContext, publicResource?: string): Promise<Response> {
  const methods = [...new Set(rows.flatMap((row) => Object.keys(row.methods)))];
  const cfg = config(ctx.env);
  const cors = openWidget(methods);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  const row = rows.find((candidate) => request.method in candidate.methods) ?? rows[0];
  const requirement = row.methods[request.method as Method];
  const resource = publicResource ?? resourceOf(row, request, ctx.resources);
  let response: Response;
  if (requirement === undefined)
    // A protected resource answers in its own error shape; the backend allowlist in the plain one.
    response =
      row.on && row.to !== "backend"
        ? Response.json({ error: { code: "not_found", message: "Not found" } }, { status: 404 })
        : Response.json({ error: "not_found" }, { status: 404 });
  else if (resource === null) response = Response.json({ error: "app_not_found" }, { status: 404 });
  else
    try {
      response = await serve(row, needOf(row, requirement, request, resource), resource, request, ctx);
    } catch (error) {
      // A portal-only refusal is not an OAuth challenge.
      const plain =
        error instanceof PrincipalError &&
        (error.code === "portal_session_required" || error.code === "owner_session_required");
      const shape = !plain && resource && { resource, challengeScopes: row.challengeScopes, jsonRpc: row.to === "mcp" };
      response = portalError(error, request, row.operation, shape || undefined, row.to === "mcp" ? "mcp_failed" : undefined);
    }
  return withCors(cors, request, response, cfg);
}

/** Public, credential-free discovery documents the agent API publishes. */
async function discovery(request: Request, ctx: PortalContext): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const cors = publicRead();
  const cfg = config(ctx.env);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  let response: Response;
  if (request.method !== "GET" && request.method !== "HEAD")
    response = new Response(null, { status: 405, headers: { allow: "GET, HEAD, OPTIONS" } });
  else
    try {
      response = await proxy(request, target(serviceOrigin(ctx, "agent"), pathname, search), {
        fetchImpl: ctx.fetchImpl,
        headers: PUBLIC_DISCOVERY_HEADERS,
      });
    } catch (error) {
      response = portalError(error, request, "discovery");
    }
  return withCors(cors, request, response, cfg);
}

async function catalog(request: Request, kind: string, ctx: PortalContext): Promise<Response> {
  const cors = publicRead(["GET"]);
  const cfg = config(ctx.env);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  const [origin] = rankedPool(request, ctx.env);
  const response =
    !isPublicCatalogKind(kind) || (request.method !== "GET" && request.method !== "HEAD")
      ? Response.json({ error: "not_found" }, { status: 404 })
      : origin
        ? await publicCatalog(request, kind, origin, ctx.fetchImpl)
        : Response.json({ error: "catalog_unavailable" }, { status: 502 });
  return withCors(cors, request, response, cfg);
}

/** Serve one request on the portal surface. */
export async function handlePortalRequest(request: Request, ctx: PortalContext): Promise<Response> {
  const { host, pathname } = new URL(request.url);
  if (host === ctx.env.AGENT_MCP_HOST) {
    if (pathname === "/.well-known/oauth-protected-resource" || pathname === "/.well-known/oauth-protected-resource/pipeline") return oauthDiscovery(request, ctx);
    if (pathname === "/pipeline") return served(ROUTES.filter((row) => row.on === "pipelineMcp"), request, ctx, ctx.resources.dedicatedPipelineMcp);
    if (pathname === "/") return served(ROUTES.filter((row) => row.on === "agentMcp"), request, ctx, ctx.resources.dedicatedAgentMcp);
    return new Response(null, { status: 404 });
  }
  const account = await handleAuthRequest(request, ctx);
  if (account) return account;
  if (pathname === "/.well-known/api-catalog") return discovery(request, ctx);
  const catalogKind = /^\/api\/public\/catalog\/([^/]+)$/.exec(pathname)?.[1];
  if (catalogKind) return catalog(request, catalogKind, ctx);
  const rows = ROUTES.filter((row) => row.path.test(pathname));
  if (rows.length) return served(rows, request, ctx);
  const page = await passThrough(request, ctx.upstreamOrigin, ctx.fetchImpl, "portal", ctx.env.PORTAL_PAGES);
  // Build embeds the chat page in a project's Chat tab; no other page is framed.
  return pathname === "/" ? withFrameAncestors(page, config(ctx.env).build.hosts) : page;
}
