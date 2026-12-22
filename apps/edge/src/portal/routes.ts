/**
 * The portal surface at the edge. `ROUTES` (`@aomi-labs/account/policy`)
 * names every route the edge serves on a portal host: what the caller needs
 * per method and which upstream gets the request. The edge identifies the
 * caller, checks that need, mints the bearer as `aomi-edge` and forwards
 * under a header policy. Account routes (sign-in, the account graph, widget
 * and device auth) are served in-process (`../auth`); anything else passes
 * through to the portal's pages.
 */
import {
  agentMcpName,
  FRESH_LOGIN_SECONDS,
  ROUTES,
  type Method,
  type Need,
  type Route,
} from "@aomi-labs/account/policy";

import { recordAccountAnalytics } from "@aomi-labs/account/analytics";
import { hashOAuthClientId } from "@aomi-labs/account/better-auth";

import { edgeService } from "../identity";
import { config } from "../kernel/config";
import { openWidget, preflight, publicRead, withCors, withFrameAncestors } from "../kernel/cors";
import { minted, unreachable } from "../kernel/errors";
import { apiOrigins } from "../kernel/manager";
import { rankedPool } from "../kernel/pool";
import { analyticsAccepted } from "../kernel/posthog";
import { passThrough, proxy, target } from "../kernel/proxy";
import { oauthDiscovery } from "../auth/well-known";
import { handleAuthRequest } from "../auth/routes";
import { PUBLIC_CATALOG, servePublicCatalog } from "./catalog";
import { PUBLIC_ICON, publicIcon } from "../kernel/public-icon";
import type { PortalContext } from "./context";
import { projects } from "./projects";
import { portalError } from "./errors";
import { callScopes, describeToolAuth, isRunCall, mcpBadRequest, passesWithoutToken, readMcpCall, spends, type McpCall } from "./mcp";
import { admitRun, runRateLimited } from "../kernel/run-limit";
import {
  AGENT_API_HEADERS,
  BACKEND_API_HEADERS,
  PUBLIC_DISCOVERY_HEADERS,
} from "./headers";
import type { Principal } from "@aomi-labs/account/principal";
import {
  authorize,
  needOf,
  PrincipalError,
  protectedResourceMetadataUrl,
  resolvePrincipal,
  resourceOf,
  scopesOn,
} from "./principal";

export const ACCOUNT_BEARER_TTL_SECONDS = 15 * 60;

/** The backend's thread extractors read X-Thread-Id; widgets send X-Session-Id. */
function threadId(request: Request): Record<string, string> | undefined {
  const session = request.headers.get("x-session-id");
  return session && !request.headers.has("x-thread-id")
    ? { "x-thread-id": session }
    : undefined;
}

function serviceOrigin(
  ctx: PortalContext,
  service: "agent" | "payment",
): string {
  const { apiServer, payment } = config(ctx.env);
  const origin = service === "payment" ? payment : apiServer;
  if (!origin)
    throw unreachable(new Error(`${service} origin is not configured`));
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
  const body = (await request
    .clone()
    .json()
    .catch(() => null)) as { signature?: unknown } | null;
  return typeof body?.signature === "string" && body.signature.length > 0;
}

/** A sign-in within `FRESH_LOGIN_SECONDS`; one with no readable creation time is stale. */
function signedInRecently(
  principal: Extract<Principal, { kind: "cookie" | "session_bearer" }>,
  now: number,
): boolean {
  const created = principal.session.session?.createdAt;
  const at =
    created instanceof Date
      ? created.getTime()
      : created
        ? new Date(created).getTime()
        : Number.NaN;
  return (
    Number.isFinite(at) && at <= now && now - at <= FRESH_LOGIN_SECONDS * 1000
  );
}

function mintToken(
  ctx: PortalContext,
  request: Request,
  claims: Parameters<ReturnType<typeof edgeService>["mint"]>[0],
) {
  return minted(() => edgeService(ctx.env).mint(claims));
}

function mint(
  ctx: PortalContext,
  request: Request,
  claims: Parameters<ReturnType<typeof edgeService>["mint"]>[0],
) {
  return mintToken(ctx, request, claims).then((token) => token.accessToken);
}

/**
 * The backend's /api (or the manager, for its control-plane routes), with an
 * account bearer or anonymously.
 */
async function toBackend(
  row: Route,
  request: Request,
  principal: Principal,
  ctx: PortalContext,
): Promise<Response> {
  const url = new URL(request.url);
  const { search } = url;
  const pathname = row.rewrite
    ? row.rewrite[1] + url.pathname.slice(row.rewrite[0].length)
    : url.pathname;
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
    return url;
  });
  return proxy(request, targets, {
    fetchImpl: ctx.fetchImpl,
    headers: BACKEND_API_HEADERS,
    bearer,
    set: threadId(request),
  });
}

export function scopedBearer(
  ctx: PortalContext,
  request: Request,
  principal: Exclude<Principal, { kind: "none" }>,
  scopes: readonly string[],
  resource: string,
  service: "agent" | "payment",
  grantId?: string,
) {
  const oauth = principal.kind === "oauth" ? principal : null;
  return mint(ctx, request, {
    role: "user",
    subject: principal.accountId,
    audience: service === "payment" ? "aomi-payment" : "aomi-api-server",
    ttlSeconds: ACCOUNT_BEARER_TTL_SECONDS,
    delegated: {
      scope: scopes.join(" "),
      resource,
      ...callerClaims(principal),
      grant_id: grantId,
      // A raw session token never enters an internal assertion; only the fact that one exists.
      sid: !oauth || oauth.sessionBound ? "session-bound" : undefined,
    },
  });
}

/** The agent API or payment service, with a bearer scoped to both the resource and the service. */
async function toScopedApi(
  request: Request,
  principal: Exclude<Principal, { kind: "none" }>,
  scopes: readonly string[],
  resource: string,
  service: "agent" | "payment",
  ctx: PortalContext,
  call: McpCall | null = null,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const locked = agentMcpName(ctx.resources, resource);
  const isMcp = Boolean(locked) || resource === ctx.resources.mcp;
  const upstreamPath = locked ? `/v1/mcp/${locked}` : isMcp ? "/v1/mcp" : pathname;
  const upstreamResource = isMcp ? `${ctx.resources.portalOrigin}${upstreamPath}` : resource;
  const oauth = principal.kind === "oauth" ? principal : null;
  const checkout = spends(call);
  // MCP callers without a credit grant can still inspect an x402 challenge,
  // pay explicitly or recover a paid Build. Older servers reject a zero budget.
  const budget: Record<string,string> = {};
  if (checkout && oauth) {
    if (!oauth.guest && oauth.clientId && oauth.budget)
      Object.assign(budget, checkoutBudget(oauth, scopes));
    else {
      budget["x-aomi-proof-only"] = "1";
      budget["x-aomi-grant-budget-microusd"] = "0";
    }
  }
  // Backend's task and commit events follow the browser's choice. Like the
  // budget, clients cannot send this header themselves.
  const analytics: Record<string, string> =
    principal.kind === "cookie" && analyticsAccepted(request)
      ? { "x-aomi-analytics-consent": "accepted" }
      : {};
  // A token jti changes on refresh. Use the same account/client budget as REST.
  const bearer = await scopedBearer(ctx, request, principal, scopes, upstreamResource, service,
    checkout ? undefined : oauth?.grantId);
  const send = (attempt: Request) =>
    proxy(attempt, target(serviceOrigin(ctx, service), upstreamPath, search), {
      fetchImpl: ctx.fetchImpl,
      headers: AGENT_API_HEADERS,
      bearer,
      set: { ...threadId(request), ...budget, ...analytics },
    });
  return service === "agent"
    ? untilLoaded(request, send, ctx.wait)
    : send(request);
}

/**
 * The grant's budget root for api-server's admission, beside the run's own
 * `x-aomi-run-budget-microusd`. From the verified token only: clients cannot
 * send these headers, which are not on `AGENT_API_HEADERS`.
 */
export function checkoutBudget(principal: Extract<Principal, { kind: "oauth" }>, scopes: readonly string[]) {
  if (!principal.budget || !principal.clientId || principal.guest)
    throw new PrincipalError(403, "insufficient_scope", [...scopes]);
  return {
    "x-aomi-grant-budget-microusd": String(principal.budget.microusd),
    "x-aomi-grant-budget-period": principal.budget.period,
  };
}

const AGENT_LOADING_ATTEMPTS = 8;

/**
 * The API server refuses a turn with 503 `agent_loading` before dispatching
 * anything (the turn provably never started) while a hosted agent's artifact
 * lands on its backend. Wait that out here, bounded by its Retry-After, so a
 * cold host reads as a slow first turn rather than an error.
 */
async function untilLoaded(
  request: Request,
  send: (attempt: Request) => Promise<Response>,
  wait: PortalContext["wait"],
): Promise<Response> {
  for (let attempt = 1; ; attempt += 1) {
    const last = attempt === AGENT_LOADING_ATTEMPTS;
    const response = await send(last ? request : request.clone());
    if (last || response.status !== 503) return response;
    const body = (await response
      .clone()
      .json()
      .catch(() => null)) as { error?: { code?: unknown } } | null;
    if (body?.error?.code !== "agent_loading") return response;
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
  // The one Aomi MCP (and its per-agent paths): discovery, the public tools and
  // the cap tools on `/` need no token; every tool called with a token, on both
  // general and per-agent MCP, checks its own scope on the ladder.
  const isMcp = row.to === "mcp";
  const call = isMcp ? await readMcpCall(request) : null;
  if (row.operation === "aomi.mcp" && !request.headers.has("authorization") && passesWithoutToken(call)) {
    const refusal = isRunCall(call) && (await admitRun(ctx.env, request));
    if (refusal) return runRateLimited(refusal, { rpc: call!, signIn: resource && protectedResourceMetadataUrl(resource) });
    const response = await proxy(request, target(serviceOrigin(ctx, "agent"), "/v1/mcp", ""), {
      fetchImpl: ctx.fetchImpl, headers: AGENT_API_HEADERS,
    });
    return call?.method === "tools/list" ? describeToolAuth(response) : response;
  }
  if (isMcp && "resource" in need) need = { ...need, scopes: callScopes(call) };
  const started = Date.now();
  const principal = await resolvePrincipal(request, need, ctx);
  if (row.to === "mcp" && principal.kind !== "oauth")
    throw new PrincipalError(401, "invalid_token");
  const scopes = authorize(principal, need, ctx);
  // One JSON-RPC object per request: a batch would carry tools the edge never judged.
  if (isMcp && call === null) return mcpBadRequest();
  if (row.approve && principal.kind !== "none" && !mayApprove(principal))
    return Response.json(
      { code: "commit_approval_forbidden", status: 403 },
      { status: 403 },
    );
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
  const refusal = isRunCall(call) && "accountId" in principal && (await admitRun(ctx.env, request, principal));
  if (refusal) return runRateLimited(refusal, { rpc: call!, signIn: resource && protectedResourceMetadataUrl(resource) });
  let response: Response;
  if (row.to === "backend") {
    response = await toBackend(row, request, principal, ctx);
  } else if (
    principal.kind === "none" ||
    (row.to === "bearer" && principal.kind === "oauth")
  ) {
    throw new PrincipalError(401, "unauthenticated");
  } else if (row.to === "bearer") {
    // Hosted backends trust `aomi-edge` only, so the former Vercel `aomi-build` mint moved here.
    const { accessToken, expiresAt } = await mintToken(ctx, request, {
      role: "user",
      subject: principal.accountId,
      audience: "aomi-backend",
      ttlSeconds: ACCOUNT_BEARER_TTL_SECONDS,
    });
    response = Response.json(
      { bearer: accessToken, expires_at: expiresAt },
      { headers: { "cache-control": "no-store" } },
    );
  } else {
    // MCP: Edge checks the tool's one scope, then forwards the grant's rungs
    // so api-server enforces the same operation table.
    const minted = row.to === "mcp" ? scopesOn(principal, resource!, ctx) : scopes;
    response = await toScopedApi(request, principal, minted, resource!, row.to === "payment" ? "payment" : "agent", ctx, call);
    if (row.operation === "aomi.mcp" && call?.method === "tools/list")
      response = await describeToolAuth(response);
    // HTTP acceptance only. Never inspect a user's streamed tool result.
    if (isMcp && response.ok && principal.kind === "oauth" && !principal.guest &&
        principal.clientId && principal.grantId && callScopes(call)[0] === "aomi:read") {
      const clientHash = hashOAuthClientId(principal.clientId);
      recordAccountAnalytics({
        event: "mcp_read_forwarded",
        distinctId: principal.accountId,
        dedupKey: `mcp_read_forwarded:${clientHash}:${principal.grantId}`,
        timestamp: new Date(),
        properties: { client_id_hash: clientHash },
      });
    }
  }
  response = new Response(response.body, response);
  response.headers.append(
    "server-timing",
    `edge_auth;dur=${authMs.toFixed(1)}`,
  );
  return response;
}

/** Serve the request with the rows its path matches. */
async function served(rows: readonly Route[], request: Request, ctx: PortalContext, publicResource?: string): Promise<Response> {
  const methods = [...new Set(rows.flatMap((row) => Object.keys(row.methods)))];
  const cfg = config(ctx.env);
  const cors = openWidget(methods);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  const row =
    rows.find((candidate) => request.method in candidate.methods) ?? rows[0];
  const requirement = row.methods[request.method as Method];
  const resource = publicResource ?? resourceOf(row, request, ctx.resources);
  let response: Response;
  if (requirement === undefined)
    // A protected resource answers in its own error shape; the backend allowlist in the plain one.
    response =
      row.on && row.to !== "backend"
        ? Response.json(
            { error: { code: "not_found", message: "Not found" } },
            { status: 404 },
          )
        : Response.json({ error: "not_found" }, { status: 404 });
  else if (resource === null)
    response = Response.json({ error: "agent_not_found" }, { status: 404 });
  else
    try {
      response = await serve(
        row,
        needOf(row, requirement, request, resource),
        resource,
        request,
        ctx,
      );
    } catch (error) {
      // A portal-only refusal is not an OAuth challenge.
      const plain =
        error instanceof PrincipalError &&
        (error.code === "portal_session_required" ||
          error.code === "owner_session_required");
      const shape = !plain &&
        resource && {
          resource,
          challengeScopes: row.challengeScopes,
          jsonRpc: row.to === "mcp",
        };
      response = portalError(
        error,
        request,
        row.operation,
        shape || undefined,
        row.to === "mcp" ? "mcp_failed" : undefined,
      );
    }
  return withCors(cors, request, response, cfg);
}

/** Public, credential-free discovery documents the agent API publishes. */
async function discovery(
  request: Request,
  ctx: PortalContext,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const cors = publicRead();
  const cfg = config(ctx.env);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  let response: Response;
  if (request.method !== "GET" && request.method !== "HEAD")
    response = new Response(null, {
      status: 405,
      headers: { allow: "GET, HEAD, OPTIONS" },
    });
  else
    try {
      response = await proxy(
        request,
        target(serviceOrigin(ctx, "agent"), pathname, search),
        {
          fetchImpl: ctx.fetchImpl,
          headers: PUBLIC_DISCOVERY_HEADERS,
        },
      );
    } catch (error) {
      response = portalError(error, request, "discovery");
    }
  return withCors(cors, request, response, cfg);
}

async function catalog(
  request: Request,
  kind: string,
  ctx: PortalContext,
): Promise<Response> {
  const cors = publicRead(["GET"]);
  const cfg = config(ctx.env);
  if (request.method === "OPTIONS") return preflight(cors, request, cfg);
  const response = await servePublicCatalog(
    request,
    kind,
    ctx.env,
    ctx.fetchImpl,
  );
  return withCors(cors, request, response, cfg);
}

/** Serve one request on the portal surface. */
export async function handlePortalRequest(request: Request, ctx: PortalContext): Promise<Response> {
  const { host, pathname } = new URL(request.url);
  if (host === ctx.env.AGENT_MCP_HOST) {
    if (
      pathname === "/.well-known/oauth-protected-resource" ||
      pathname.startsWith("/.well-known/oauth-protected-resource/")
    )
      return oauthDiscovery(request, ctx);
    if (pathname === "/")
      return served(ROUTES.filter((row) => row.on === "mcp"), request, ctx, ctx.resources.mcp);
    const agentResource = `https://${ctx.env.AGENT_MCP_HOST}${pathname}`;
    if (agentMcpName(ctx.resources, agentResource))
      return served(ROUTES.filter((row) => row.on === "agentMcp"), request, ctx, agentResource);
    return new Response(null, { status: 404 });
  }
  if (ctx.env.AGENT_MCP_HOST && (pathname === "/v1/mcp" || pathname.startsWith("/v1/mcp/")))
    return new Response(null, { status: 404 });
  if (pathname === "/api/developer/projects") {
    try {
      if (request.headers.has("authorization") || (request.method !== "GET" && request.headers.get("origin") !== new URL(request.url).origin))
        throw new PrincipalError(403, "csrf_failed");
      const principal = await resolvePrincipal(request, {resource:ctx.resources.pipelineRest, scopes:[]}, ctx);
      if (principal.kind !== "cookie" || principal.guest) throw new PrincipalError(401, "unauthenticated");
      if (request.method !== "GET" && !signedInRecently(principal, ctx.now()))
        return Response.json({code:"login_stale"},{status:403});
      return await projects(request,principal.accountId);
    } catch (error) {
      return portalError(error,request,"projects");
    }
  }
  const account = await handleAuthRequest(request, ctx);
  if (account) return account;
  if (pathname === "/.well-known/api-catalog") return discovery(request, ctx);
  const catalogKind = PUBLIC_CATALOG.exec(pathname)?.[1];
  if (catalogKind) return catalog(request, catalogKind, ctx);
  if (PUBLIC_ICON.test(pathname))
    return publicIcon(request, ctx.env, ctx.fetchImpl, "portal");
  const rows = ROUTES.filter((row) => row.path.test(pathname));
  if (rows.length) return served(rows, request, ctx);
  const page = await passThrough(request, ctx.upstreamOrigin, ctx.fetchImpl, "portal", ctx.env.PORTAL_PAGES);
  // Build embeds the chat page in a project's Chat tab; no other page is framed.
  return pathname === "/" ? withFrameAncestors(page, config(ctx.env).build.hosts) : page;
}
