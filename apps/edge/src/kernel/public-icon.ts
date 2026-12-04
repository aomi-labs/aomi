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

/**
 * The icon from the backend. It is public, so no cookie or bearer crosses,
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
  const { pathname } = new URL(request.url);
  try {
    const icon = await proxy(
      request,
      rankedPool(request, env).map((origin) => target(origin, pathname)),
      { fetchImpl, headers: HEADERS },
    );
    return withCors(publicRead(), request, icon, config(env));
  } catch (error) {
    return errorResponse(error, {
      surface,
      operation: `${PUBLIC_ICON.exec(pathname)?.[1] === "tokens" ? "token" : "package"}.icon`,
      request,
    });
  }
}
