import {
  MCP_DPOP_REQUIRED,
  resourcePolicy,
  resourcesFor,
  type ResourcePolicy,
  type Resources,
} from "@aomi-labs/account/policy";

import type { Auth } from "@aomi-labs/account/better-auth";

import { authServer } from "../auth/server";
import type { EdgeEnv } from "../env";
import { config } from "../kernel/config";
import { wait as sleep, type FetchLike, type WaitLike } from "../kernel/proxy";

/** Everything the portal surface needs per request, resolved once. */
export type PortalContext = {
  env: EdgeEnv;
  /** The public portal origin this request arrived on (its own host). */
  portalOrigin: string;
  /** Where the portal's pages are reached from the edge (never the public host). */
  upstreamOrigin: string | null;
  /** The Better Auth server (sessions, OAuth, signing keys). */
  auth: () => Auth;
  /** Origins whose cookie writes and reads the portal trusts. */
  trustedOrigins: readonly string[];
  resources: Resources;
  fetchImpl: FetchLike;
  wait: WaitLike;
  now: () => number;
};

export function isPortalHost(env: EdgeEnv, host: string): boolean {
  return config(env).portal.hosts.has(host.toLowerCase());
}

export function portalContext(
  request: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike,
  wait: WaitLike = sleep,
  /** The API host serving headless callers: no pages, no trusted origins. */
  headless = false,
  now: () => number = Date.now,
  surface: "portal" | "build" = "portal",
): PortalContext | null {
  const url = new URL(request.url);
  const { portal, build } = config(env);
  const dedicated = headless || url.host === env.AGENT_MCP_HOST;
  if (surface === "build" && !build.hosts.has(url.host.toLowerCase())) return null;
  if (surface !== "build" && !dedicated && (!portal.hosts.has(url.host.toLowerCase()) || (!portal.upstream && !env.PORTAL_PAGES))) return null;
  const issuerOrigin = env.BETTER_AUTH_URL ? new URL(env.BETTER_AUTH_URL).origin : url.origin;
  return {
    env,
    portalOrigin: url.origin,
    upstreamOrigin: headless || surface === "build" ? null : portal.upstream,
    trustedOrigins: headless ? [] : surface === "build" ? [url.origin] : [...new Set([url.origin, ...portal.trustedOrigins])],
    auth: () => authServer(env, dedicated ? new URL(issuerOrigin).host : url.host, surface === "build" ? url.origin : undefined),
    // Host aliases share the canonical OAuth identity. Keep the request URL
    // unchanged: browser origin checks and DPoP still bind to the transport.
    resources: resourcesFor(issuerOrigin, env.AGENT_MCP_HOST),
    fetchImpl,
    wait,
    now,
  };
}

/** The policy of one protected resource this portal origin hosts (an agent-locked MCP path included). */
export function policyFor(
  resource: string,
  ctx: Pick<PortalContext, "resources">,
): ResourcePolicy {
  const policy = resourcePolicy(ctx.resources, MCP_DPOP_REQUIRED, resource);
  if (!policy) throw new Error(`unknown protected resource ${resource}`);
  return policy;
}
