/**
 * The Landing surface: its API consoles call the backend's public thread
 * routes anonymously (no account, no bearer); every other path, pages
 * included, goes to the private Landing page Worker.
 */
import type { EdgeEnv } from "./env";
import { config } from "./kernel/config";
import { errorResponse } from "./kernel/errors";
import { rankedPool } from "./kernel/pool";
import { passThrough, proxy, target, type FetchLike } from "./kernel/proxy";
import { PUBLIC_CATALOG, servePublicCatalog } from "./portal/catalog";
import { BACKEND_API_HEADERS } from "./portal/headers";

const ROUTES: readonly [RegExp, readonly string[]][] = [
  [/^\/api\/thread\/(?:state|updates|events|models)$/, ["GET"]],
  [/^\/api\/thread\/(?:chat|interrupt|model)$/, ["POST"]],
  [/^\/api\/system$/, ["POST"]],
  [/^\/api\/exec\/simulate$/, ["POST"]],
  [/^\/api\/threads$/, ["GET", "POST"]],
  [/^\/api\/threads\/[^/]+$/, ["GET", "PATCH", "DELETE"]],
];

export function isLandingHost(env: EdgeEnv, host: string): boolean {
  return config(env).landing.hosts.has(host.toLowerCase());
}

export async function handleLandingRequest(
  request: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike,
): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const catalog = pathname.match(PUBLIC_CATALOG);
  if (catalog) return servePublicCatalog(request, catalog[1]!, env, fetchImpl);
  if (
    !ROUTES.some(
      ([path, methods]) =>
        path.test(pathname) && methods.includes(request.method),
    )
  )
    return passThrough(request, null, fetchImpl, "landing", env.LANDING_PAGES);
  try {
    const targets = rankedPool(request, env).map((origin) =>
      target(origin, pathname, search),
    );
    return await proxy(request, targets, {
      fetchImpl,
      headers: BACKEND_API_HEADERS,
    });
  } catch (error) {
    return errorResponse(error, {
      surface: "landing",
      operation: "proxy.request",
      request,
    });
  }
}
