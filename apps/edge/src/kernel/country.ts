import type { EdgeEnv } from "../env";
import { config } from "./config";
import { analyticsAccepted } from "./posthog";

/** Where a Portal or Landing page that accepted analytics asks for its visitor's country. */
export const COUNTRY_PATH = "/api/analytics/country";

// Cloudflare's codes for an unknown country and for Tor.
const SENTINELS = new Set(["XX", "T1"]);

/**
 * The country Cloudflare derived from the connection, as an ISO 3166-1
 * alpha-2 code, or null. Only the request Cloudflare handed the Worker carries
 * it (`request.cf`); no header counts (`CF-IPCountry` included), since a
 * caller can send any header. Nothing else of `cf` is read.
 */
export function cloudflareCountry(request: Request): string | null {
  const country = (request as Request & { cf?: { country?: unknown } }).cf
    ?.country;
  if (typeof country !== "string") return null;
  const code = country.toUpperCase();
  return /^[A-Z]{2}$/.test(code) && !SENTINELS.has(code) ? code : null;
}

/**
 * Answers COUNTRY_PATH on a Portal or Landing host; null for any other
 * request, which the Worker serves as before. Only a same-origin browser GET
 * that `analyticsAccepted` (with this origin as the only trusted one: no
 * bearer, the accepted consent cookie) gets `{ country_code }`; every other
 * request, and one whose country is unknown, gets an empty 204. Never cached.
 */
export function countryResponse(
  incoming: Request,
  env: EdgeEnv,
): Response | null {
  const url = new URL(incoming.url);
  if (url.pathname !== COUNTRY_PATH) return null;
  const host = url.host.toLowerCase();
  const { portal, landing, build } = config(env);
  if (
    build.hosts.has(host) ||
    host === env.AGENT_MCP_HOST?.toLowerCase() ||
    !(portal.hosts.has(host) || landing.hosts.has(host))
  )
    return null;
  const headers = { "cache-control": "no-store" };
  if (incoming.method !== "GET")
    return new Response(null, {
      status: 405,
      headers: { ...headers, allow: "GET" },
    });
  const origin = incoming.headers.get("origin");
  const sameOrigin =
    incoming.headers.get("sec-fetch-site") === "same-origin" &&
    (origin === null || origin === url.origin);
  const country =
    sameOrigin && analyticsAccepted(incoming, [url.origin])
      ? cloudflareCountry(incoming)
      : null;
  return country
    ? Response.json({ country_code: country }, { headers })
    : new Response(null, { status: 204, headers });
}
