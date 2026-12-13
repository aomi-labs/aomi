/**
 * The api surface (api.aomi.dev): the public host for venues, the CLI and MCP.
 * A pure router over the backend pool, the API Server, the manager and the
 * payment service. It serves `/.well-known/x402` itself (`./x402`).
 */
import type { EdgeEnv } from "../env";
import { config } from "../kernel/config";
import { preflight, withCors } from "../kernel/cors";
import { EdgeError, errorResponse } from "../kernel/errors";
import { routingKeyFor } from "../kernel/pool";
import { admitRun, runRateLimited } from "../kernel/run-limit";
import { proxy, target, type FetchLike, type WaitLike } from "../kernel/proxy";
import { exchangeRcToken, RC_TOKEN_PATH, rcOidcConfig } from "./rc-oidc";
import { CORS, resolveRoute, type Route } from "./routes";
import { x402Document } from "./x402";

/** How long a hosted-agent placement lookup is reused in this isolate before re-probing. */
export const PLACEMENT_TTL_MS = 20_000;
const PLACEMENT_MAX_ENTRIES = 512;
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const PLACEMENT_MISS_STATUSES = new Set([502, 503, 521, 522, 523, 530]);
const placementCache = new Map<
  string,
  { origins: ReadonlySet<string>; expiresAt: number }
>();

const placementKey = (route: Route) =>
  `${route.agent}\0${route.targets.map((url) => url.origin).sort().join(",")}`;

export const resetPlacementCache = () => placementCache.clear();

function getCachedPlacement(key: string): ReadonlySet<string> | undefined {
  const entry = placementCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    placementCache.delete(key);
    return undefined;
  }
  return entry.origins;
}

function setCachedPlacement(key: string, origins: ReadonlySet<string>): void {
  const now = Date.now();
  if (placementCache.size >= PLACEMENT_MAX_ENTRIES && !placementCache.has(key)) {
    for (const [k, v] of placementCache) {
      if (v.expiresAt <= now) placementCache.delete(k);
    }
    if (placementCache.size >= PLACEMENT_MAX_ENTRIES) {
      const oldest = placementCache.keys().next().value;
      if (oldest !== undefined) placementCache.delete(oldest);
    }
  }
  placementCache.set(key, { origins, expiresAt: now + PLACEMENT_TTL_MS });
}

/**
 * True when an upstream response indicates this origin cannot serve the hosted
 * agent (unavailable/failover status or explicit `agent_not_found`). Ordinary
 * application-level 404s (e.g., missing session or thread) return false.
 */
async function isPlacementMiss(response: Response): Promise<boolean> {
  if (PLACEMENT_MISS_STATUSES.has(response.status)) return true;
  if (response.status !== 404) return false;
  if (!(response.headers.get("content-type") ?? "").includes("application/json"))
    return false;
  const body = (await response
    .clone()
    .json()
    .catch(() => null)) as { error?: unknown; code?: unknown } | null;
  if (!body || typeof body !== "object") return false;
  if (body.error === "agent_not_found" || body.code === "agent_not_found")
    return true;
  return (
    typeof body.error === "object" &&
    body.error !== null &&
    (body.error as { code?: unknown }).code === "agent_not_found"
  );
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
): Promise<{ targets: URL[]; cached: boolean }> {
  if (!route.agent) return { targets: route.targets, cached: false };
  const key = placementKey(route);
  const cached = getCachedPlacement(key);
  if (cached) {
    const targets = route.targets.filter((url) => cached.has(url.origin));
    if (targets.length) return { targets, cached: true };
    placementCache.delete(key);
  }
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
    if (targets.length) {
      setCachedPlacement(key, new Set(targets.map((url) => url.origin)));
      return { targets, cached: false };
    }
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
  const opts = {
    fetchImpl,
    headers: route.headers,
    forwarded: true as const,
  };
  if (!route.agent) return proxy(request, route.targets, opts);

  const key = placementKey(route);
  const placement = await placed(route, fetchImpl, waitImpl);
  // Only replay a safe read after invalidating a stale cached placement.
  // Writes are never automatically replayed because the first backend may
  // have already executed or partially processed the request.
  const canRetry = placement.cached && SAFE_METHODS.has(request.method);

  const retryFresh = async (): Promise<Response> => {
    const fresh = await placed(route, fetchImpl, waitImpl);
    try {
      const retried = await proxy(request, fresh.targets, opts);
      if (await isPlacementMiss(retried)) placementCache.delete(key);
      return retried;
    } catch (error) {
      placementCache.delete(key);
      throw error;
    }
  };

  let response: Response;
  try {
    response = await proxy(
      canRetry ? request.clone() : request,
      placement.targets,
      opts,
    );
  } catch (error) {
    placementCache.delete(key);
    if (canRetry) return retryFresh();
    throw error;
  }

  if (await isPlacementMiss(response)) {
    placementCache.delete(key);
    if (canRetry) {
      void response.body?.cancel();
      return retryFresh();
    }
  }
  return response;
}

export async function handleApiRequest(
  request: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike,
  waitImpl: WaitLike,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === RC_TOKEN_PATH) return handleRcToken(request, env);
  const route = resolveRoute(url, env, routingKeyFor(request, url));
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
    response = await proxyRoute(request, route, fetchImpl, waitImpl);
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
