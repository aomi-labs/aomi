/**
 * The api surface (api.aomi.dev): the public host for venues, the CLI and MCP.
 * A pure router over the backend pool, the API Server, the manager and the
 * payment service. It serves `/.well-known/x402` itself (`./x402`).
 */
import { withDatabase } from "@aomi-labs/account";
import { portalContext } from "../portal/context";
import { portalError } from "../portal/errors";
import { forwardBuildOAuth, presentsOAuth } from "./build-oauth";
import type { EdgeEnv } from "../env";
import { config } from "../kernel/config";
import { preflight, withCors } from "../kernel/cors";
import { EdgeError, errorResponse } from "../kernel/errors";
import { admitRun, runRateLimited } from "../kernel/run-limit";
import { FAILOVER_STATUSES, SAFE_METHODS, proxy, target, type FetchLike, type WaitLike } from "../kernel/proxy";
import { exchangeRcToken, RC_TOKEN_PATH, rcOidcConfig } from "./rc-oidc";
import { CORS, resolveRoute, type Route } from "./routes";
import { x402Document } from "./x402";

export const PLACEMENT_TTL_MS = 20_000;
const placements = new Map<string, { origins: Set<string>; expiresAt: number }>();
export const resetPlacementCache = () => placements.clear();

function remember(key: string, targets: URL[]) {
  const now = Date.now();
  if (placements.size >= 512 && !placements.has(key)) {
    for (const [id, entry] of placements) {
      if (entry.expiresAt <= now) placements.delete(id);
    }
    if (placements.size >= 512) placements.delete(placements.keys().next().value!);
  }
  const origins = new Set(targets.map((url) => url.origin));
  placements.set(key, { origins, expiresAt: now + PLACEMENT_TTL_MS });
}

async function placementMiss(response: Response) {
  if (FAILOVER_STATUSES.has(response.status)) return true;
  if (response.status !== 404 || !response.headers.get("content-type")?.includes("application/json")) return false;
  const body: { code?: string; error?: string | { code?: string } } | null =
    await response.clone().json().catch(() => null);
  return body?.error === "agent_not_found" || body?.code === "agent_not_found" ||
    (typeof body?.error === "object" && body.error?.code === "agent_not_found");
}

/**
 * Hosted-agent placement: keep only the targets that hold the agent's active
 * artifact right now. A miss wakes that backend's reconciler, so the request
 * waits at the edge (bounded) while a small artifact materializes.
 */
async function placed(
  route: Route,
  fetchImpl: FetchLike,
  waitImpl: WaitLike,
): Promise<URL[]> {
  // Up to ten probes a second apart: long enough for a small artifact to land.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const available = await Promise.all(
      route.targets.map(async (url) => {
        // A dedicated probe, not /health: liveness stays a process-level signal.
        const probe = target(
          url.origin,
          "/availability",
          `?agent=${encodeURIComponent(route.agent!)}`,
        );
        // Placement must not wait indefinitely for a hung pool member.
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 1_500);
        try {
          const response = await fetchImpl(
            new Request(probe, { signal: controller.signal }),
            { cache: "no-store" },
          );
          void response.body?.cancel();
          return response.ok;
        } catch {
          return false;
        } finally {
          clearTimeout(timeout);
        }
      }),
    );
    const targets = route.targets.filter((_, index) => available[index]);
    if (targets.length) return targets;
    if (attempt + 1 < 10) await waitImpl(1_000);
  }
  throw new EdgeError(503, "agent_unavailable");
}

async function proxyRoute(
  request: Request,
  route: Route,
  fetchImpl: FetchLike,
  waitImpl: WaitLike,
): Promise<Response> {
  if (!route.targets.length) throw new EdgeError(503, "fleet_unavailable");
  const opts = { fetchImpl, headers: route.headers, forwarded: true as const };
  if (!route.agent) return proxy(request, route.targets, opts);

  const key = `${route.agent}\0${route.targets.map((url) => url.origin).sort().join(",")}`;
  const cached = placements.get(key);
  let targets = cached && cached.expiresAt > Date.now()
    ? route.targets.filter((url) => cached.origins.has(url.origin))
    : [];

  // Only a cached read can retry. A fresh probe or any write is the last attempt.
  for (;;) {
    const retry = targets.length > 0 && SAFE_METHODS.has(request.method);
    if (!targets.length) {
      placements.delete(key);
      targets = await placed(route, fetchImpl, waitImpl);
      remember(key, targets);
    }
    try {
      const response = await proxy(retry ? request.clone() : request, targets, opts);
      if (!(await placementMiss(response))) return response;
      placements.delete(key);
      if (!retry) return response;
      void response.body?.cancel();
    } catch (error) {
      placements.delete(key);
      if (!retry) throw error;
    }
    targets = [];
  }
}

export async function handleApiRequest(
  request: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike,
  waitImpl: WaitLike,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === RC_TOKEN_PATH) return handleRcToken(request, env);
  const route = await resolveRoute(url, env, request.method);
  if (!route) return new Response("Not found", { status: 404 });

  // A preflight is checked against the method it asks about.
  const method =
    request.method === "OPTIONS"
      ? request.headers.get("access-control-request-method")?.toUpperCase()
      : request.method;
  const policy = CORS[route.name];
  const cfg = config(env);

  if (route.methods && method && !route.methods.includes(method))
    return withCors(
      policy,
      request,
      new Response("Method not allowed", {
        status: 405,
        headers: { allow: route.methods.join(", ") },
      }),
      cfg,
    );
  if (request.method === "OPTIONS") return preflight(policy, request, cfg);

  let response: Response;
  try {
    if (route.document) return withCors(policy, request, x402Document(request), cfg);
    if (route.name === "builds" && request.method === "POST" && url.pathname === "/v1/run") {
      const refusal = await admitRun(env, request);
      if (refusal) {
        const signIn = env.BETTER_AUTH_URL && new URL("/.well-known/oauth-authorization-server", env.BETTER_AUTH_URL).href;
        return withCors(policy, request, runRateLimited(refusal, { signIn }), cfg);
      }
    }
    const tool = route.buildTool;
    if (/^bearer\s+aomi_pk_/i.test(request.headers.get("authorization")?.trim() ?? "") &&
        (!tool || tool === "aomi_commit" || request.headers.has("origin") || request.headers.has("payment-signature") || request.headers.has("aomi-cap")))
      return withCors(policy, request, Response.json({code:"project_forbidden"},{status:403}), cfg);

    if (tool && presentsOAuth(request) && !rcOidcConfig(env)) {
      if (!env.BETTER_AUTH_URL) throw new EdgeError(503, "auth_unavailable");
      const ctx = portalContext(request, env, fetchImpl, waitImpl, true)!;
      const forward = () => forwardBuildOAuth(request, route, tool, ctx);
      const database = env.HYPERDRIVE?.connectionString;
      try {
        response = await (database ? withDatabase(database, forward) : forward());
      } catch (error) {
        response = portalError(error, request, tool, { resource: ctx.resources.pipelineRest });
      }
    } else {
      response = await proxyRoute(request, route, fetchImpl, waitImpl);
    }
  } catch (error) {
    response = errorResponse(error, {
      surface: "api",
      operation: route.name,
      request,
    });
  }
  return response.status === 101
    ? response
    : withCors(policy, request, response, cfg);
}

/** The RC token exchange; a deployment that is not RC answers like any unknown path. */
async function handleRcToken(
  request: Request,
  env: EdgeEnv,
): Promise<Response> {
  const cfg = rcOidcConfig(env);
  if (!cfg) return new Response("Not found", { status: 404 });
  const edge = config(env);
  if (request.method === "OPTIONS") return preflight(CORS.agent, request, edge);
  let response: Response;
  try {
    response = await exchangeRcToken(request, env, cfg);
  } catch (error) {
    response = errorResponse(error, {
      surface: "api",
      operation: "rc-token",
      request,
    });
  }
  return withCors(CORS.agent, request, response, edge);
}
