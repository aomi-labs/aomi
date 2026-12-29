import type { EdgeEnv } from "../env";
import { config } from "./config";
import { publicRead, withCors } from "./cors";
import { errorResponse } from "./errors";
import { rankedPool } from "./pool";
import { proxy, target, type FetchLike } from "./proxy";

/**
 * A public icon the backend serves: a package's, the path the Library's
 * `icon_url` names (`/api/packages/<publisher%2Fname>/icon`), or a token's,
 * the path a trace `token:<id>` key names (`/api/tokens/<id>/icon`).
 */
export const PUBLIC_ICON = /^\/api\/(packages|tokens)\/[^/]+\/icon$/;

const HEADERS = {
  request: new Set(["accept"]),
  response: new Set([
    "content-type",
    "content-length",
    "cache-control",
    "x-content-type-options",
    "content-security-policy",
  ]),
};

/** The data center's own cache; absent outside Workers. */
const edgeCache = () =>
  (globalThis as { caches?: { default?: Pick<Cache, "match" | "put"> } }).caches
    ?.default;

/**
 * The icon from this data center's cache, else from the backend, kept for as
 * long as its `cache-control` allows: a token icon's id names its release, so
 * for good; a package's for minutes. It is public, so no cookie or bearer crosses,
 * and any page may read it: an embedded widget on a partner's origin draws it
 * as a CSS mask, which loads in CORS mode.
 */
export async function publicIcon(
  request: Request,
  env: EdgeEnv,
  fetchImpl: FetchLike,
  surface: string,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const { origin, pathname } = new URL(request.url);
  const cache = request.method === "GET" ? edgeCache() : undefined;
  const key = origin + pathname;
  try {
    const hit = await cache?.match(key).catch(() => undefined);
    if (hit) return withCors(publicRead(), request, hit, config(env));
    const icon = await proxy(
      request,
      rankedPool(request, env).map((origin) => target(origin, pathname)),
      { fetchImpl, headers: HEADERS },
    );
    if (
      icon.status === 200 &&
      icon.headers.get("cache-control")?.startsWith("public")
    )
      await cache?.put(key, icon.clone()).catch(() => undefined);
    return withCors(publicRead(), request, icon, config(env));
  } catch (error) {
    return errorResponse(error, {
      surface,
      operation: `${PUBLIC_ICON.exec(pathname)?.[1] === "tokens" ? "token" : "package"}.icon`,
      request,
    });
  }
}
