import { withDatabase } from "@aomi-labs/account";
import { collectAccountAnalytics } from "@aomi-labs/account/analytics";

import { rcOidcConfig } from "./api/rc-oidc";
import { AGENT_PATH } from "./api/routes";
import { handleApiRequest } from "./api/surface";
import { buildContext, isBuildHost } from "./build/context";
import { handleBuildRequest } from "./build/routes";
import type { EdgeEnv } from "./env";
import { withSecurityHeaders } from "./kernel/cors";
import { config } from "./kernel/config";
import { countryResponse } from "./kernel/country";
import { EdgeError, errorResponse } from "./kernel/errors";
import { analyticsAccepted, sendAccountAnalytics } from "./kernel/posthog";
import { wait, type FetchLike, type WaitLike } from "./kernel/proxy";
import { startTrace } from "./kernel/trace";
import { handleLandingRequest, isLandingHost } from "./landing";
import { portalContext, type PortalContext } from "./portal/context";
import { refreshOpening } from "./portal/opening";
import { refreshFigures } from "./portal/opening-figures";
import { handlePortalRequest } from "./portal/routes";

export type { EdgeEnv } from "./env";

/**
 * One Worker, four surfaces chosen by host: an app origin's API paths (the
 * portal, Build or Landing) or the public api host. Each surface owns its outside shape
 * and speaks the one inside shape the Rust services expect.
 */
export async function handleRequest(
  incoming: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
  waitImpl: WaitLike = wait,
  waitUntil?: (promise: Promise<unknown>) => void,
): Promise<Response> {
  // Before startTrace and any database or proxy: Cloudflare metadata lives on the original request.
  const country = countryResponse(incoming, env);
  if (country) return withSecurityHeaders(country);
  const request = startTrace(incoming);
  const requestUrl = new URL(request.url);
  const redirect = config(env).portal.redirects.get(requestUrl.host.toLowerCase());
  if (redirect)
    return withSecurityHeaders(new Response(null, {
      status: 308,
      headers: {
        "cache-control": "no-store",
        location: `${redirect}${requestUrl.pathname}${requestUrl.search}`,
      },
    }));
  // Account events recorded while serving a Portal page's request go to PostHog
  // after it, when its browser accepted analytics. Otherwise none is recorded.
  const withAnalytics = async (portal: PortalContext): Promise<Response> => {
    const fn = () => handlePortalRequest(request, portal);
    if (!analyticsAccepted(request, portal.trustedOrigins)) return fn();
    const { result, events } = await collectAccountAnalytics(fn);
    const sent = sendAccountAnalytics(env.POSTHOG_PROJECT_TOKEN, env.EDGE_TOPOLOGY ?? "dev", events, fetchImpl);
    if (waitUntil) waitUntil(sent);
    else await sent;
    return result;
  };
  const portal = portalContext(request, env, fetchImpl, waitImpl);
  // The account surface opens a pool over Hyperdrive on first use; it closes after the request.
  const database = env.HYPERDRIVE?.connectionString;
  if (portal && database)
    return withSecurityHeaders(await withDatabase(database, () => withAnalytics(portal), waitUntil));
  const build = portal ? null : buildContext(request, env, fetchImpl);
  // Build reads builder API keys from the same database, opened only when a request needs it.
  if (build && database)
    return withSecurityHeaders(await withDatabase(database, () => handleBuildRequest(request, build), waitUntil));
  // A Build host without its upstream fails closed instead of falling to the public API.
  if (!portal && !build && isBuildHost(env, requestUrl.host)) {
    const error = new EdgeError(503, "build_unconfigured");
    return withSecurityHeaders(errorResponse(error, { surface: "build", operation: "context", request }));
  }
  // Headless clients sign in as a guest and call Agent REST on the API host,
  // authorized like the portal by bearer only. RC keeps its OIDC identity path.
  const { pathname } = requestUrl;
  const guest = pathname === "/api/auth/guest";
  if (
    !portal && !build && !isLandingHost(env, requestUrl.host) && !rcOidcConfig(env) &&
    (guest || (config(env).apiServer && AGENT_PATH.test(pathname)))
  ) {
    if (guest && request.headers.has("origin"))
      return withSecurityHeaders(Response.json({ error: "not_found" }, { status: 404 }));
    const headers = new Headers(request.headers);
    headers.delete("cookie");
    const bare = new Request(request, { headers });
    const headless = portalContext(bare, env, fetchImpl, waitImpl, true)!;
    return withSecurityHeaders(
      database
        ? await withDatabase(database, () => handlePortalRequest(bare, headless), waitUntil)
        : await handlePortalRequest(bare, headless),
    );
  }
  const response = portal
    ? await withAnalytics(portal)
    : build
      ? await handleBuildRequest(request, build)
      : isLandingHost(env, requestUrl.host)
        ? await handleLandingRequest(request, env, fetchImpl)
        : await handleApiRequest(request, env, fetchImpl, waitImpl);
  return withSecurityHeaders(response);
}

/** The cron: refresh the stories and the figures every Portal visitor reads
 * (portal/opening.ts, portal/opening-figures.ts). Neither waits for the other or
 * stops it, and the run fails when one of them does. */
export async function handleScheduled(
  env: EdgeEnv,
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<void> {
  const database = env.HYPERDRIVE?.connectionString;
  const portal =
    env.BETTER_AUTH_URL &&
    portalContext(new Request(env.BETTER_AUTH_URL), env, (input, init) => fetch(input, init));
  if (!portal) return;
  const runs = await Promise.allSettled([
    refreshFigures(portal),
    database &&
      withDatabase(
        database,
        () => refreshOpening(portal, (own) => handlePortalRequest(own, portal)),
        waitUntil,
      ),
  ]);
  const errors = runs.flatMap((run) => (run.status === "rejected" ? [run.reason] : []));
  if (errors.length) throw new AggregateError(errors, errors.map(String).join("; "));
}
